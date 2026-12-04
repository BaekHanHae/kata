import type { ExchangeState, ExchangeStore } from '../src/core/document-exchange'
import { emptyExchange } from '../src/core/document-exchange'
import { compareRevisions, revisionData, revisionType, snapshotDocument } from '../src/core/revision'
import type { DocumentRecord } from '../src/core/store'
import type { CloudDocument } from '../src/core/sync-documents'
import { decode, findDocument, insertDocument, pullRevisions } from './cell-documents'
import { initializeCell, type CellDatabase } from './cell-storage'

function local(record: CloudDocument): DocumentRecord {
  return { ...record, createdAt: record.created_at, updatedAt: record.updated_at }
}

export async function d1ExchangeStore(cell: CellDatabase, journal?: {
  prepare(version: string, next: string): Promise<void>
  finish(next: string): Promise<void>
}): Promise<ExchangeStore> {
  await initializeCell(cell)
  const table = cell.table('document_exchange')
  await cell.batch([{ sql: `INSERT INTO ${table} (id, version, state) VALUES (1, ?, ?)
    ON CONFLICT(id) DO NOTHING`, params: [crypto.randomUUID(), JSON.stringify(emptyExchange())] }])
  return {
    async read() {
      const [row] = await cell.rows(`SELECT version, state FROM ${table} WHERE id = 1`)
      if (!row) throw new Error('exchange-state-unavailable')
      return { version: String(row.version), state: JSON.parse(String(row.state)) as ExchangeState }
    },
    async readDocument(id, revision) {
      const root = await findDocument(cell, id)
      if (!root || root.type === revisionType) return
      if (revision === 'base') return local(root)
      if (revision) {
        const pinned = await findDocument(cell, revision)
        if (!pinned || pinned.type !== revisionType || revisionData(pinned.fields).원본 !== 'doc:' + id) return
        return snapshotDocument(local(root), local(pinned))
      }
      const head = (await pullRevisions(cell, id)).map(local).sort(compareRevisions).at(-1)
      return snapshotDocument(local(root), head)
    },
    async commit(version, state, document) {
      const next = crypto.randomUUID()
      await journal?.prepare(version, next)
      const serialized = JSON.stringify(state)
      if (!document) {
        const [result] = await cell.batch([{ sql: `UPDATE ${table} SET version = ?, state = ? WHERE id = 1 AND version = ?`,
          params: [next, serialized, version] }])
        if (result.meta?.changes) await journal?.finish(next)
        return !!result.meta?.changes
      }
      const draft = decode({ ...document, created_at: document.createdAt, updated_at: document.updatedAt })
      if (typeof draft === 'string') throw new Error(draft)
      const result = await insertDocument(cell, draft, undefined, false, { version, next, state: serialized })
      if (result.status === 'conflict' && result.reason === 'exchange-version') return false
      if (result.status !== 'inserted') throw new Error(result.reason ?? 'exchange-write')
      await journal?.finish(next)
      return true
    },
  }
}
