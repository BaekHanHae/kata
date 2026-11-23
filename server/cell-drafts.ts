import { canonicalFields } from '../src/core/sync-documents'
import type { Candidates } from '../src/core/validator'
import { decode, insertDocument } from './cell-documents'
import { draftTableStatement, type CellDatabase } from './cell-storage'

export type CellDraft = { id: string; type: string; fields: Candidates; source: string; created_at: string }

export async function proposeDraft(cell: CellDatabase, type: string, fields: Candidates, source: string) {
  const id = crypto.randomUUID()
  await cell.batch([
    draftTableStatement(cell),
    {
      sql: `INSERT INTO ${cell.table('drafts')} (id, type, fields, source, created_at) VALUES (?, ?, ?, ?, ?)`,
      params: [id, type, canonicalFields(fields), source, new Date().toISOString()],
    },
  ])
  return id
}

export async function listDrafts(cell: CellDatabase) {
  const [, list] = await cell.batch([
    draftTableStatement(cell),
    { sql: `SELECT id, type, fields, source, created_at FROM ${cell.table('drafts')} ORDER BY created_at DESC, id DESC` },
  ])
  return (list.results ?? []).map(parseDraft)
}

function parseDraft(row: Record<string, unknown>): CellDraft {
  return {
    id: String(row.id), type: String(row.type), fields: JSON.parse(String(row.fields)),
    source: String(row.source), created_at: String(row.created_at),
  }
}

export async function discardDraft(cell: CellDatabase, id: string) {
  const [, deleted] = await cell.batch([
    draftTableStatement(cell),
    { sql: `DELETE FROM ${cell.table('drafts')} WHERE id = ?`, params: [id] },
  ])
  return !!deleted.meta?.changes
}

export async function confirmDraft(cell: CellDatabase, id: string) {
  const [, result] = await cell.batch([
    draftTableStatement(cell),
    { sql: `SELECT * FROM ${cell.table('drafts')} WHERE id = ?`, params: [id] },
  ])
  const row = result.results?.[0]
  if (!row) return { outcome: 'missing' as const }
  const draft = parseDraft(row)
  const document = decode({
    id, type: draft.type, fields: draft.fields, created_at: draft.created_at, updated_at: new Date().toISOString(),
  })
  if (typeof document === 'string') return { outcome: 'invalid' as const, reason: document }
  const inserted = await insertDocument(cell, document, true)
  return inserted.status === 'inserted' ? { outcome: 'confirmed' as const, document }
    : { outcome: 'invalid' as const, reason: inserted.reason ?? 'Draft is no longer pending' }
}
