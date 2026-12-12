import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import type { CellEnv } from '../server/cell-storage'

const [root = '.', iterationsArg = '15'] = process.argv.slice(2)
const iterations = Number(iterationsArg)
assert.ok(Number.isSafeInteger(iterations) && iterations > 0)
const load = (file: string) => import(pathToFileURL(resolve(root, file)).href)
const { openCell, initializeCell } = await load('server/cell-storage.ts') as typeof import('../server/cell-storage')
const { readDocumentLookups } = await load('server/cell-documents.ts') as typeof import('../server/cell-documents')
const { measureRequest } = await load('server/request-timing.ts') as typeof import('../server/request-timing')

const date = '2026-12-12T00:00:00.000Z'
const cellId = 'local_' + 'e'.repeat(48)
const sizes = [100, 1_000, 10_000]

for (const documentCount of sizes) {
  const db = new DatabaseSync(':memory:')
  let dispatched = 0
  const plans = new Set<string>()
  let explain = false
  const local: NonNullable<CellEnv['LOCAL_CELLS_DB']> = {
    prepare(sql) {
      return { bind: (...params: string[]) => ({ sql, params }) } as never
    },
    async batch(statements) {
      dispatched += statements.length
      db.exec('BEGIN')
      try {
        const results = (statements as unknown as { sql: string; params: string[] }[]).map(({ sql, params }) => {
          const stmt = db.prepare(sql)
          if (stmt.columns().length) {
            if (explain) {
              for (const row of db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...params)) {
                plans.add(String(row.detail).replaceAll(cellId, 'cell'))
              }
            }
            return { success: true, results: stmt.all(...params) }
          }
          return { success: true, meta: { changes: Number(stmt.run(...params).changes) } }
        })
        db.exec('COMMIT')
        return results
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
  const cell = openCell({ LOCAL_CELLS_DB: local }, cellId)
  await initializeCell(cell, true)
  const document = db.prepare(`INSERT INTO ${cell.table('documents')} VALUES (?, ?, ?, ?, ?, ?)`)
  const insert = (id: string, type: string, version: number, fields: object) => {
    document.run(id, type, version, JSON.stringify(fields), date, date)
  }
  const sources = documentCount * 0.4
  db.exec('BEGIN')
  for (let i = 0; i < sources; i++) {
    const id = 'quote-' + i
    const fields = { 건명: 'fixture', 거래처: 'fixture', 항목: [{ 품목: 'item', 수량: 2, 단가: 4000 }], 소비세: 800 }
    insert(id, '견적서', 2, fields)
    insert('invoice-' + i, '청구서', 3, { ...fields, 근거견적: 'doc:' + id })
    if (i % 2 === 0) {
      insert('revision-' + i, '문서 개정', 1, {
        원본: 'doc:' + id, 차수: 2, 값: { ...fields, 거래처: 'updated' },
      })
    }
  }
  db.exec('COMMIT')
  assert.equal(Number(db.prepare(`SELECT count(*) AS n FROM ${cell.table('documents')}`).get()?.n), documentCount)

  explain = true
  const probe = await readDocumentLookups(cell)
  explain = false
  assert.equal(Object.keys(probe).length, sources)
  for (let i = 0; i < sources; i++) {
    assert.deepEqual(probe['invoice-' + i], {
      견적거래처: { state: 'value', value: i % 2 === 0 ? 'updated' : 'fixture' },
      견적합계: { state: 'value', value: '8800', format: 'yen' },
    })
  }

  const samples: number[] = []
  const counts = new Set<number>()
  const log = console.log
  let observed: { db_query_count?: number } = {}
  let example: string | undefined
  console.log = line => { observed = JSON.parse(String(line)); example = String(line) }
  try {
    for (let i = -3; i < iterations; i++) {
      const request = new Request('https://fixture.invalid/api/documents?lookup=*')
      dispatched = 0
      const start = performance.now()
      const response = await measureRequest(request, async () => Response.json({ lookups: await readDocumentLookups(cell) }))
      const elapsed = performance.now() - start
      assert.equal(response.status, 200)
      if (observed.db_query_count !== undefined) assert.equal(observed.db_query_count, dispatched)
      if (i >= 0) {
        samples.push(elapsed)
        counts.add(dispatched)
      }
    }
  } finally { console.log = log }
  samples.sort((a, b) => a - b)
  const pct = (p: number) => Number(samples[Math.ceil(samples.length * p) - 1].toFixed(2))
  const ordered = Object.keys(probe).sort().map(id => [id, probe[id]])
  console.log(JSON.stringify({ documents: documentCount, lookup_documents: sources, revisions: sources / 2,
    iterations, p50_ms: pct(0.5), p95_ms: pct(0.95), db_query_count: [...counts],
    result_checksum: createHash('sha256').update(JSON.stringify(ordered)).digest('hex'),
    plan: [...plans], ...(observed.db_query_count !== undefined && { log: JSON.parse(example!) }) }))
  db.close()
}
