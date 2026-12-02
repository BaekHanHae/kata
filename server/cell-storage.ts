import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { documentSchemas } from '../src/core/validator'
import { cells } from './accounts-schema'
import type { AuthEnv } from './auth'

type Statement = { sql: string; params?: string[] }
type QueryResult = { success: boolean; results?: Record<string, unknown>[]; meta?: { changes?: number } }
type LocalStatement = { bind(...values: string[]): LocalStatement }
type LocalD1 = {
  prepare(sql: string): LocalStatement
  batch(statements: LocalStatement[]): Promise<QueryResult[]>
}

export type CellEnv = AuthEnv & {
  LOCAL_CELLS_DB?: LocalD1
  CF_ACCOUNT_ID?: string
  CF_API_TOKEN?: string
}

async function cloud<T>(env: CellEnv, path = '', body?: unknown): Promise<T> {
  if (!env.CF_ACCOUNT_ID || !/^[a-f0-9]{32}$/i.test(env.CF_ACCOUNT_ID) || !env.CF_API_TOKEN) {
    throw new Error('Cloud cell configuration unavailable')
  }
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/d1/database${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json() as { success: boolean; result: T }
  if (!response.ok || !data.success) throw new Error(`D1 API rejected request (${response.status})`)
  return data.result
}

async function cloudDatabase(env: CellEnv, name: string) {
  type RemoteDatabase = { name: string; uuid: string }
  const lookup = async () => (await cloud<RemoteDatabase[]>(env, `?name=${encodeURIComponent(name)}`))
    .find(database => database.name === name)
  const existing = await lookup()
  if (existing) return existing.uuid
  try {
    return (await cloud<RemoteDatabase>(env, '', { name })).uuid
  } catch (error) {
    // A concurrent request or lost response can leave the database created.
    const created = await lookup()
    if (created) return created.uuid
    throw error
  }
}

type Table = 'types' | 'documents' | 'relations' | 'index_values' | 'events' | 'drafts' | 'import_attempts' | 'plugin_registrations'

export function openCell(env: CellEnv, id: string) {
  const local = /^local_[0-9a-f]{48}$/.test(id) ? env.LOCAL_CELLS_DB : undefined
  if (!local && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('Invalid cell binding')
  }
  const table = (name: Table) => local ? `${id}_${name}` : name
  async function batch(statements: Statement[]) {
    const results = local
      ? await local.batch(statements.map(({ sql, params }) => local.prepare(sql).bind(...params ?? [])))
      : await cloud<QueryResult[]>(env, `/${id}/query`, { batch: statements })
    if (results.length !== statements.length || results.some(result => !result.success)) {
      throw new Error('Cell query failed')
    }
    return results
  }
  async function rows(sql: string, params?: string[]) {
    return (await batch([{ sql, params }]))[0].results ?? []
  }
  return { id, table, batch, rows }
}

export type CellDatabase = ReturnType<typeof openCell>

export function draftTableStatement(cell: CellDatabase) {
  return { sql: `CREATE TABLE IF NOT EXISTS ${cell.table('drafts')} (
    id TEXT PRIMARY KEY NOT NULL, type TEXT NOT NULL, fields TEXT NOT NULL,
    source TEXT NOT NULL, created_at TEXT NOT NULL
  )` }
}

export function attemptTableStatement(cell: CellDatabase) {
  return { sql: `CREATE TABLE IF NOT EXISTS ${cell.table('import_attempts')} (
    id TEXT PRIMARY KEY, token_id TEXT NOT NULL, payload TEXT NOT NULL, first_failure TEXT, failed INTEGER NOT NULL
  )` }
}

export async function initializeCell(cell: CellDatabase) {
  const { table, batch } = cell
  const types = table('types'), documents = table('documents'), relations = table('relations')
  await batch([
    draftTableStatement(cell),
    { sql: `CREATE TABLE IF NOT EXISTS ${types} (name TEXT NOT NULL, version INTEGER NOT NULL, schema TEXT NOT NULL, PRIMARY KEY (name, version))` },
    { sql: `CREATE TABLE IF NOT EXISTS ${documents} (id TEXT PRIMARY KEY NOT NULL, type TEXT NOT NULL, type_version INTEGER NOT NULL, fields TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (type, type_version) REFERENCES ${types}(name, version))` },
    { sql: `CREATE TABLE IF NOT EXISTS ${relations} (from_doc TEXT NOT NULL REFERENCES ${documents}(id), field TEXT NOT NULL, to_doc TEXT NOT NULL REFERENCES ${documents}(id), PRIMARY KEY (from_doc, field))` },
    { sql: `CREATE INDEX IF NOT EXISTS ${relations}_target_idx ON ${relations}(to_doc)` },
    { sql: `CREATE TABLE IF NOT EXISTS ${table('index_values')} (doc_id TEXT NOT NULL REFERENCES ${documents}(id), field TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (doc_id, field))` },
    { sql: `CREATE TABLE IF NOT EXISTS ${table('events')} (id TEXT PRIMARY KEY NOT NULL, doc_id TEXT NOT NULL REFERENCES ${documents}(id), revision INTEGER NOT NULL, field TEXT, old_value TEXT, new_value TEXT, actor TEXT NOT NULL, created_at TEXT NOT NULL)` },
    ...documentSchemas.map(schema => ({
      sql: `INSERT INTO ${types} (name, version, schema) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`,
      params: [schema.type_name, String(schema.type_version), JSON.stringify(schema)],
    })),
  ])
}

function registry(env: CellEnv) {
  if (!env.ACCOUNTS_DB) throw new Error('Cell registry unavailable')
  return drizzle(env.ACCOUNTS_DB)
}

export async function findCell(env: CellEnv, userId: string) {
  const [entry] = await registry(env).select().from(cells).where(eq(cells.userId, userId))
  return entry
}

export async function startCell(env: CellEnv, userId: string) {
  if (await findCell(env, userId)) return false
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(userId))
  const key = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 48)
  const id = env.LOCAL_CELLS_DB ? `local_${key}` : await cloudDatabase(env, `kata-cell-${key}`)
  await initializeCell(openCell(env, id))
  const inserted = await registry(env).insert(cells).values({
    userId, cellDbId: id, createdAt: new Date(),
  }).onConflictDoNothing({ target: cells.userId }).returning({ user: cells.userId })
  return inserted.length > 0
}
