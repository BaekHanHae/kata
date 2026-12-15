import { lookupDefinitionError } from '../src/core/lookup'
import { builtinTypes, lookupInvoiceSchema } from '../src/core/builtin-types'
import { stable } from '../src/core/trade-review'
import type { CellDatabase } from './cell-storage'

function draftTableStatement(cell: CellDatabase) {
  return { sql: `CREATE TABLE IF NOT EXISTS ${cell.table('drafts')} (
    id TEXT PRIMARY KEY NOT NULL, type TEXT NOT NULL, fields TEXT NOT NULL,
    source TEXT NOT NULL, created_at TEXT NOT NULL
  )` }
}

function attemptTableStatement(cell: CellDatabase) {
  return { sql: `CREATE TABLE IF NOT EXISTS ${cell.table('import_attempts')} (
    id TEXT PRIMARY KEY, token_id TEXT NOT NULL, payload TEXT NOT NULL, first_failure TEXT, failed INTEGER NOT NULL
  )` }
}

function baseline(cell: CellDatabase) {
  const { table } = cell
  const types = table('types'), documents = table('documents'), relations = table('relations')
  return [
    draftTableStatement(cell),
    { sql: `CREATE TABLE IF NOT EXISTS ${types} (name TEXT NOT NULL, version INTEGER NOT NULL, schema TEXT NOT NULL, PRIMARY KEY (name, version))` },
    { sql: `CREATE TABLE IF NOT EXISTS ${documents} (id TEXT PRIMARY KEY NOT NULL, type TEXT NOT NULL, type_version INTEGER NOT NULL, fields TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (type, type_version) REFERENCES ${types}(name, version))` },
    { sql: `CREATE TABLE IF NOT EXISTS ${relations} (from_doc TEXT NOT NULL REFERENCES ${documents}(id), field TEXT NOT NULL, to_doc TEXT NOT NULL REFERENCES ${documents}(id), PRIMARY KEY (from_doc, field))` },
    { sql: `CREATE INDEX IF NOT EXISTS ${relations}_target_idx ON ${relations}(to_doc)` },
    { sql: `CREATE TABLE IF NOT EXISTS ${table('index_values')} (doc_id TEXT NOT NULL REFERENCES ${documents}(id), field TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (doc_id, field))` },
    { sql: `CREATE TABLE IF NOT EXISTS ${table('events')} (id TEXT PRIMARY KEY NOT NULL, doc_id TEXT NOT NULL REFERENCES ${documents}(id), revision INTEGER NOT NULL, field TEXT, old_value TEXT, new_value TEXT, actor TEXT NOT NULL, created_at TEXT NOT NULL)` },
    attemptTableStatement(cell),
    { sql: `CREATE TABLE IF NOT EXISTS ${table('plugin_registrations')} (
      id TEXT PRIMARY KEY, plugin_id TEXT NOT NULL, release_version TEXT NOT NULL, release_hash TEXT NOT NULL,
      manifest TEXT NOT NULL, registered_by TEXT NOT NULL, registered_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 0, activated_by TEXT, activated_at TEXT, deactivated_by TEXT, deactivated_at TEXT,
      review_checks TEXT, credential_id TEXT, credential_hash TEXT, UNIQUE(plugin_id, release_version)
    )` },
    { sql: `CREATE UNIQUE INDEX IF NOT EXISTS ${table('plugin_registrations')}_active ON ${table('plugin_registrations')}(plugin_id) WHERE active = 1` },
  ]
}

const canonicalSql = (sql: string) => sql.replace(/\bIF NOT EXISTS\b/gi, '').replace(/\s+/g, '').toLowerCase()

function hold(reason: string): never {
  throw new Error(`Cell migration held: ${reason}`)
}

async function hash(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function initializeCell(cell: CellDatabase, provision = false) {
  const ledger = cell.table('schema_migrations')
  const types = cell.table('types')
  const ledgerDdl = { sql: `CREATE TABLE IF NOT EXISTS ${ledger} (
    version INTEGER PRIMARY KEY, hash TEXT NOT NULL CHECK(length(hash) = 64), applied_at TEXT NOT NULL
  )` }
  const ddl = [...baseline(cell), ledgerDdl]
  const packs = cell.table('library_packs')
  const libraryDdl = { sql: `CREATE TABLE IF NOT EXISTS ${packs} (
    id TEXT NOT NULL, version TEXT NOT NULL, content_hash TEXT NOT NULL CHECK(length(content_hash) = 64),
    file_hash TEXT NOT NULL, payload TEXT NOT NULL, mapping TEXT NOT NULL, applied_by TEXT NOT NULL,
    applied_at TEXT NOT NULL, PRIMARY KEY (id, version)
  )` }
  const exchange = cell.table('document_exchange')
  const exchangeDdl = { sql: `CREATE TABLE IF NOT EXISTS ${exchange} (
    id INTEGER PRIMARY KEY CHECK(id = 1), version TEXT NOT NULL, state TEXT NOT NULL
  )` }
  const identity = cell.table('exchange_identity')
  const identityDdl = { sql: `CREATE TABLE IF NOT EXISTS ${identity} (
    version INTEGER PRIMARY KEY, key_data TEXT NOT NULL
  )` }
  // Match the prototype DDL exactly so existing replay receipts survive adoption.
  const requests = cell.table('app_requests')
  const requestsDdl = { sql: `CREATE TABLE IF NOT EXISTS ${requests} (app TEXT, nonce TEXT, digest TEXT, result TEXT, PRIMARY KEY(app,nonce))` }
  const objectsFor = (entries: { sql: string }[]) =>
    new Map(entries.map(({ sql }) => [sql.match(/IF NOT EXISTS (\w+)/)![1], canonicalSql(sql)]))
  const baseObjects = objectsFor(ddl)
  const expected = objectsFor([...ddl, libraryDdl, exchangeDdl, identityDdl, requestsDdl])
  const prefix = cell.id.startsWith('local_') ? `${cell.id}_` : ''
  const physicalHash = await hash(JSON.stringify([...baseObjects.values()].map(sql => prefix ? sql.replaceAll(prefix, '') : sql)))
  const libraryHash = await hash(canonicalSql(libraryDdl.sql).replaceAll(packs, 'library_packs'))
  const exchangeHash = await hash(canonicalSql(exchangeDdl.sql).replaceAll(exchange, 'document_exchange'))
  const identityHash = await hash(canonicalSql(identityDdl.sql).replaceAll(identity, 'exchange_identity'))
  const requestsHash = await hash(canonicalSql(requestsDdl.sql).replaceAll(requests, 'app_requests'))
  const catalogHash = await hash(stable(builtinTypes))
  const objects = await cell.rows(
    "SELECT name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND substr(name, 1, 7) != 'sqlite_' AND name != '_cf_KV'"
      + (prefix ? ' AND substr(name, 1, ?) = ?' : ''),
    prefix ? [String(prefix.length), prefix] : [],
  )
  // SQLite may expose D1's internal objects alongside the cell tables.
  for (const { name, sql } of objects) {
    if (typeof name !== 'string' || typeof sql !== 'string' || expected.get(name) !== canonicalSql(sql)) {
      hold('unknown-structure')
    }
  }
  const present = new Set(objects.map(row => row.name))
  const core = ['types', 'documents', 'relations', 'events', 'index_values'] as const
  if (objects.length && core.some(name => !present.has(cell.table(name)))) hold('incomplete-legacy-core')

  const [historyResult, typesResult] = await cell.batch([
    { sql: present.has(ledger) ? `SELECT version, hash FROM ${ledger} ORDER BY version` : 'SELECT 1 WHERE 0' },
    { sql: present.has(types) ? `SELECT name, version, schema FROM ${types}` : 'SELECT 1 WHERE 0' },
  ])
  const history = historyResult.results ?? []
  if (history.length > 6 || history.some(({ version, hash }, index) =>
    version !== index + 1 || hash !== [physicalHash, catalogHash, libraryHash, exchangeHash, identityHash, requestsHash][index])) hold('migration-history')
  if (history.length && [...baseObjects.keys()].some(name => !present.has(name))
    || history.length >= 3 && !present.has(packs) || history.length >= 4 && !present.has(exchange)
    || history.length >= 5 && !present.has(identity) || history.length >= 6 && !present.has(requests)) hold('missing-migrated-structure')

  const existing = new Map((typesResult.results ?? []).map(row => [JSON.stringify([row.name, row.version]), row.schema]))
  const catalog = builtinTypes.map(schema => {
    const { type_name: name, type_version: version } = schema
    const key = JSON.stringify([name, version])
    const stored = existing.get(key)
    const encoded = JSON.stringify(schema)
    if (existing.has(key)) {
      let matches = false
      try { matches = typeof stored === 'string' && stable(JSON.parse(stored)) === stable(schema) }
      catch { /* Invalid JSON is a conflicting definition. */ }
      if (!matches) hold(`type-conflict:${name}@${version}`)
    }
    return { name, version: String(version), data: typeof stored === 'string' ? stored : encoded, encoded, present: existing.has(key) }
  })
  const lookupSeed = lookupInvoiceSchema
  const lookupKey = JSON.stringify([lookupSeed.type_name, lookupSeed.type_version])
  if (existing.has(lookupKey)) {
    let matches = false
    try { matches = stable(JSON.parse(String(existing.get(lookupKey)))) === stable(lookupSeed) } catch { /* Invalid definition. */ }
    if (!matches) hold('type-conflict:청구서@3')
  }
  if (provision && history.length < 2 && existing.size === 0) {
    const problem = lookupDefinitionError(lookupSeed.fields)
    if (problem) throw new Error(problem)
    catalog.push({ name: lookupSeed.type_name, version: String(lookupSeed.type_version), data: JSON.stringify(lookupSeed),
      encoded: JSON.stringify(lookupSeed), present: existing.has(lookupKey) })
  }
  if (history.length >= 2 && catalog.some(row => !row.present)) hold('missing-migrated-type')
  if (history.length === 6) return

  const stamp = (version: string, digest: string, condition = '1', params: string[] = []) => ({
    // The CHECK constraint aborts the entire batch if the expected catalog changed.
    sql: `INSERT INTO ${ledger} (version, hash, applied_at)
      VALUES (?, CASE WHEN ${condition} THEN ? ELSE '' END, ?) ON CONFLICT(version) DO NOTHING`,
    params: [version, ...params, digest, new Date().toISOString()],
  })
  // The D1 write transaction serializes each numbered step. The last statement is
  // the checkpoint, so a failed batch can be retried without an in-flight lock.
  if (!history.length) await cell.batch([...ddl, stamp('1', physicalHash)])
  if (history.length < 2) await cell.batch([
    ...catalog.map(({ name, version, encoded }) => ({
      sql: `INSERT INTO ${types} (name, version, schema) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`,
      params: [name, version, encoded],
    })),
    stamp('2', catalogHash, catalog.map(() =>
      `EXISTS (SELECT 1 FROM ${types} WHERE name = ? AND version = ? AND schema = ?)`).join(' AND '),
    catalog.flatMap(({ name, version, data }) => [name, version, data])),
  ])
  if (history.length < 3) await cell.batch([libraryDdl, stamp('3', libraryHash)])
  if (history.length < 4) await cell.batch([exchangeDdl, stamp('4', exchangeHash)])
  if (history.length < 5) await cell.batch([identityDdl, stamp('5', identityHash)])
  await cell.batch([requestsDdl, stamp('6', requestsHash)])
}
