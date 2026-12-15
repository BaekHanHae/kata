import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import 'fake-indexeddb/auto'
import { initializeCell, openCell } from '../server/cell-storage'
import { decode, fieldIssues, pullDocuments, restoreDocuments } from '../server/cell-documents'
import { builtinTypes, requireBuiltinType } from '../src/core/builtin-types'
import { createCellArchive } from '../src/core/cell-archive'
import { resolvePackCoreType } from '../src/core/library-type-ref'
import { getDocument, importCellArchive } from '../src/core/store'
import { usableTrade } from '../src/core/trade-review'
import { validate } from '../src/core/validator'
import legacyDdl from './fixtures/p02-legacy-ddl.json'
import hashes from './fixtures/p02-builtin-hashes.json'

const id = 'local_' + 'b'.repeat(48)
const neighbor = 'local_' + 'e'.repeat(48)
const time = '2026-01-02T00:00:00.000Z'
const work = { 제목: 'fixture', 담당: '담당자', 상태: '미착수', 메모: 'preserve' }
const commonTrade = { 건명: 'fixture', 거래처: 'buyer', 담당: '담당자', 항목: [{ 품목: 'part', 단가: 500, 수량: 2 }] }
const quote = { ...commonTrade, 유효기한: '2026-01-20', 상태: '승인' }
const invoice = { ...commonTrade, 청구일: time.slice(0, 10), 입금기한: '2026-01-20', 상태: '발행됨', 근거견적: 'doc:quote' }

function fixture(kind: 'empty' | 'old' | 'lazy') {
  const sqlite = new DatabaseSync(':memory:')
  let interrupted = false
  let writeBatches = 0
  const env = { LOCAL_CELLS_DB: {
    prepare(sql: string) { return { bind: (...params: string[]) => ({ sql, params }) } as never },
    async batch(raw: unknown[]) {
      const rows = raw as { sql: string; params: string[] }[]
      sqlite.exec('BEGIN')
      try {
        const result = rows.map(({ sql, params }) => {
          if (interrupted && params.includes('청구서') && sql.startsWith('INSERT INTO')) {
            interrupted = false
            throw new Error('fixture interrupted during type seed')
          }
          const statement = sqlite.prepare(sql)
          return /^\s*SELECT\b/i.test(sql) ? { success: true, results: statement.all(...params) }
            : { success: true, meta: { changes: Number(statement.run(...params).changes) } }
        })
        sqlite.exec('COMMIT')
        if (rows.some(row => !/^\s*SELECT\b/i.test(row.sql))) writeBatches++
        return result
      } catch (error) { sqlite.exec('ROLLBACK'); throw error }
    },
  } }
  const cell = openCell(env, id)
  const adjacent = openCell(env, neighbor)
  const prefixDdl = (sql: string, target: string) => sql.replace(
    /\b(types|documents|relations_target_idx|relations|index_values|events|drafts|import_attempts|plugin_registrations_active|plugin_registrations)\b/g,
    name => target + '_' + name,
  )
  const snapshot = (target: string) => sqlite.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'table' AND substr(name,1,?) = ? ORDER BY name")
    .all(target.length + 1, target + '_').map(({ name, sql }) => [
      name, sql, sqlite.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all(),
    ])
  sqlite.exec(prefixDdl(legacyDdl.basic[0], neighbor))
  sqlite.exec(`INSERT INTO ${adjacent.table('drafts')} VALUES ('neighbor','type','{}','fixture','${time}')`)
  if (kind !== 'empty') {
    for (const sql of legacyDdl.basic) sqlite.exec(prefixDdl(sql, id))
    const insertType = sqlite.prepare(`INSERT INTO ${cell.table('types')} VALUES (?, ?, ?)`)
    for (const schema of [requireBuiltinType('작업지시', 1), requireBuiltinType('견적서', 1), requireBuiltinType('청구서', 1), requireBuiltinType('문서 개정', 1)]) {
      insertType.run(schema.type_name, schema.type_version, JSON.stringify(schema))
    }
    const insertDoc = sqlite.prepare(`INSERT INTO ${cell.table('documents')} VALUES (?, ?, ?, ?, ?, ?)`)
    insertDoc.run('quote', '견적서', 1, JSON.stringify(quote), time, time)
    insertDoc.run('bill', '청구서', 1, JSON.stringify(invoice), time, time)
    insertDoc.run('rev', '문서 개정', 1, JSON.stringify({
      원본: 'doc:quote', 이전: 'doc:quote', 차수: 1, 작성자: 'fixture', 사유: 'correction', 타입: '견적서',
      값: { ...quote, 건명: 'amended' },
      _kataReview: { source: 'fixture', fields: { 건명: { evidence: [{ id: 'source-1' }] } } },
    }), time, time)
    sqlite.exec(`INSERT INTO ${cell.table('relations')} VALUES ('bill','근거견적','quote');
      INSERT INTO ${cell.table('drafts')} VALUES ('pending','작업지시','{}','fixture','${time}');
      INSERT INTO ${cell.table('events')} VALUES ('event-1','quote',1,'건명','fixture','amended','person','${time}')`)
    if (kind === 'lazy') {
      for (const sql of legacyDdl.optional) sqlite.exec(prefixDdl(sql, id))
      sqlite.exec(`INSERT INTO ${cell.table('import_attempts')} VALUES ('failure','token','{}','',1)`)
      sqlite.exec(`INSERT INTO ${cell.table('plugin_registrations')}
        (id, plugin_id, release_version, release_hash, manifest, registered_by, registered_at)
        VALUES ('plugin','fixture','0.0.1','fixture','{}','person','${time}')`)
    }
  }
  return { cell, sqlite, snapshot, writes: () => writeBatches, interrupt: () => { interrupted = true } }
}

test('blank, original and lazy-table cells converge with zero changed old rows or neighbor rows', async () => {
  const shapes = []
  for (const kind of ['empty', 'old', 'lazy'] as const) {
    const { cell, sqlite, snapshot, writes } = fixture(kind)
    const saved = snapshot(id)
    const adjacent = snapshot(neighbor)
    await Promise.all([initializeCell(cell), initializeCell(cell)])
    const completed = snapshot(id)
    const writeCount = writes()
    await initializeCell(cell)
    await initializeCell(cell)
    assert.equal(writes(), writeCount)
    assert.deepEqual(snapshot(id), completed)
    const byName = new Map(completed.map(([name, , rows]) => [name, rows]))
    for (const [name, , old] of saved) {
      const after = byName.get(name)
      if (name === cell.table('types')) {
        assert.deepEqual(after?.filter(row => old.some(prior => row.name === prior.name && row.version === prior.version)), old)
      } else assert.deepEqual(after, old)
    }
    assert.deepEqual(snapshot(neighbor), adjacent)
    assert.deepEqual((await cell.rows(`SELECT version FROM ${cell.table('schema_migrations')} ORDER BY version`)).map(row => row.version), [1, 2, 3, 4, 5, 6])
    assert.equal((await cell.rows(`SELECT * FROM ${cell.table('types')}`)).length, 9)
    shapes.push(sqlite.prepare("SELECT name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND substr(name,1,?) = ? ORDER BY name")
      .all(id.length + 1, id + '_'))
    assert.deepEqual(shapes.at(-1), shapes[0])
    sqlite.close()
  }
})

test('interrupted catalog batch rolls back and resumes after physical checkpoint', async () => {
  const { cell, sqlite, interrupt } = fixture('empty')
  interrupt()
  await assert.rejects(initializeCell(cell), /fixture interrupted/)
  assert.equal((await cell.rows(`SELECT * FROM ${cell.table('types')}`)).length, 0)
  assert.deepEqual((await cell.rows(`SELECT version FROM ${cell.table('schema_migrations')}`)).map(row => row.version), [1])
  await initializeCell(cell)
  assert.deepEqual((await cell.rows(`SELECT version FROM ${cell.table('schema_migrations')} ORDER BY version`)).map(row => row.version), [1, 2, 3, 4, 5, 6])
  sqlite.close()
})

test('unknown column and same-version type conflict leave the cell untouched', async () => {
  for (const [reason, input] of [
    [/unknown-structure/, "ALTER TABLE TAB_documents ADD COLUMN alien TEXT"],
    [/type-conflict:견적서@1/, "UPDATE TAB_types SET schema = '{}' WHERE name = '견적서' AND version = 1"],
  ] as const) {
    const { cell, sqlite, snapshot, writes } = fixture('old')
    sqlite.exec(input.replace('TAB_', id + '_'))
    const before = snapshot(id)
    await assert.rejects(initializeCell(cell), reason)
    assert.equal(writes(), 0)
    assert.deepEqual(snapshot(id), before)
    sqlite.close()
  }
})

test('nine exact shipped schemas match prior runtime hashes and core pack references pin versions', () => {
  assert.deepEqual(builtinTypes.map(schema => [
    schema.type_name, schema.type_version, createHash('sha256').update(JSON.stringify(schema)).digest('hex'),
  ]), hashes)
  for (const [typeName, typeVersion] of [['견적서', 1], ['견적서', 2], ['청구서', 1], ['청구서', 2]] as const) {
    assert.equal(resolvePackCoreType({ scope: 'core', typeName, typeVersion }), requireBuiltinType(typeName, typeVersion))
  }
  assert.equal(resolvePackCoreType({ scope: 'core', typeName: '견적서', typeVersion: 3 }), undefined)
})

test('web and MCP field inspection agree on common field constraints', () => {
  for (const [type, version, valid, key, invalid] of [
    ['작업지시', 1, work, '상태', 'unknown'],
    ['견적서', 2, quote, '유효기한', '2026-02-30'],
    ['청구서', 2, invoice, '근거견적', 'bareId'],
  ] as const) {
    for (const fields of [valid, { ...valid, [key]: invalid }]) {
      const client = validate(requireBuiltinType(type, version).fields, fields).map(issue => [issue.field.name, issue.code])
      const server = fieldIssues(type, fields).map(issue => [issue.field, issue.code])
      assert.deepEqual(server, client)
    }
  }
})

test('v1 quote and invoice reopen and restore with the original pins and unknown evidence', async () => {
  const source = fixture('old')
  await initializeCell(source.cell)
  const docs = (await pullDocuments(source.cell)).filter(doc => doc.id === 'bill' || doc.id === 'quote')
  assert.equal(docs.length, 2)
  for (const record of docs) {
    assert.equal(record.typeVersion, 1)
    assert.equal(typeof decode(record), 'object')
    assert.equal(usableTrade(record.type, record.fields, record.review), false)
  }
  const archive = createCellArchive(docs.map(({ created_at, updated_at, ...doc }) =>
    ({ ...doc, createdAt: created_at, updatedAt: updated_at })))
  const text = JSON.stringify(archive)
  const target = fixture('empty')
  await initializeCell(target.cell)
  await restoreDocuments(target.cell, text)
  const restored = await pullDocuments(target.cell)
  assert.deepEqual(restored, docs)
  const account = 'p02-' + crypto.randomUUID()
  await importCellArchive(text, account)
  for (const record of docs) {
    const saved = await getDocument(record.id, account)
    assert.equal(saved?.typeVersion, 1)
    assert.equal(saved?.review, undefined)
    assert.deepEqual(saved?.fields, record.fields)
  }
  source.sqlite.close()
  target.sqlite.close()
})
