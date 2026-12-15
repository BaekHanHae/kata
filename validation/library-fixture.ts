import { DatabaseSync } from 'node:sqlite'
import { openCell } from '../server/cell-storage'

export function fixture() {
  const db = new DatabaseSync(':memory:')
  let writes = 0
  let stopAfter: number | undefined
  const local = {
    prepare(sql: string) { return { bind: (...params: string[]) => ({ sql, params }) } as never },
    async batch(input: unknown[]) {
      const rows = input as { sql: string; params: string[] }[]
      if (rows.some(row => !/^(SELECT|WITH)/i.test(row.sql))) writes++
      db.exec('BEGIN')
      try {
        const result = rows.map(({ sql, params }) => {
          if (/^(SELECT|WITH)/i.test(sql)) return { success: true, results: db.prepare(sql).all(...params) }
          if (stopAfter !== undefined && stopAfter-- === 0) {
            stopAfter = undefined
            throw new Error('fixture interruption')
          }
          return { success: true, meta: { changes: Number(db.prepare(sql).run(...params).changes) } }
        })
        db.exec('COMMIT')
        return result
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
  }
  const cell = openCell({ LOCAL_CELLS_DB:local }, 'local_' + '4'.repeat(48))
  const counts = () => ['library_packs', 'documents', 'index_values'].map(table =>
    db.prepare(`SELECT count(*) AS count FROM ${cell.id}_${table}`).get()?.count)
  return { local, db, cell, counts, writes: () => writes, interrupt: () => { stopAfter = 3 } }
}
