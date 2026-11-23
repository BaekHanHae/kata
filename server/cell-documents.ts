import { canonicalFields, dependencyOrder, documentRefs, localSeedId, type CloudDocument, type PushResult } from '../src/core/sync-documents'
import { documentSchemas, estimateSchema, invoiceSchema, validate } from '../src/core/validator'
import type { CellDatabase } from './cell-storage'

const maxFieldBytes = 64 * 1024
const columns = 'id, type, fields, created_at, updated_at'

function parseRow(row: Record<string, unknown>): CloudDocument {
  return {
    id: String(row.id),
    type: String(row.type),
    fields: JSON.parse(String(row.fields)),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

export async function pullDocuments(cell: CellDatabase) {
  const rows = await cell.rows(`SELECT ${columns} FROM ${cell.table('documents')} ORDER BY created_at DESC, id DESC`)
  return rows.map(parseRow)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString() === value
}

function decode(value: unknown): CloudDocument | string {
  if (!isRecord(value)) return 'Document must be an object'
  const { id, type, fields, created_at, updated_at } = value
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return 'Invalid document ID'
  if (id === localSeedId) return 'The local project seed cannot be synced'
  const schema = documentSchemas.find(item => item.type_name === type)
  if (!schema || typeof type !== 'string') return 'Unsupported document type'
  if (!isRecord(fields)) return 'Fields must be an object'
  if (Object.keys(fields).some(key => !schema.fields.some(field => field.name === key))) return 'Unknown field'
  const issues = validate(schema.fields, fields)
  if (issues.length) return issues.map(({ field, code }) => `${field.name} (${code})`).join(', ')
  if (new TextEncoder().encode(JSON.stringify(fields)).length > maxFieldBytes) return 'Fields exceed 64 KiB'
  if (!isTimestamp(created_at) || !isTimestamp(updated_at) || updated_at < created_at) return 'Invalid document timestamps'
  return { id, type, fields, created_at, updated_at }
}

function sameDocument(proposed: CloudDocument, stored: CloudDocument) {
  return proposed.type === stored.type && proposed.created_at === stored.created_at
    && proposed.updated_at === stored.updated_at && canonicalFields(proposed.fields) === canonicalFields(stored.fields)
}

async function insertDocument(cell: CellDatabase, document: CloudDocument): Promise<PushResult> {
  const { id, type, fields, created_at, updated_at } = document
  const documents = cell.table('documents')
  const [existing] = await cell.rows(`SELECT ${columns} FROM ${documents} WHERE id = ?`, [id])
  const compare = (row: Record<string, unknown>): PushResult => sameDocument(document, parseRow(row))
    ? { id, status: 'skipped' }
    : { id, status: 'conflict', reason: 'Cell version retained' }
  if (existing) return compare(existing)

  const refs = documentRefs(type, fields)
  for (const ref of refs) {
    const [target] = await cell.rows(`SELECT type FROM ${documents} WHERE id = ?`, [ref.to])
    const requiresEstimate = type === invoiceSchema.type_name && ref.field === '근거견적'
    if (!target || (requiresEstimate && target.type !== estimateSchema.type_name)) {
      return { id, status: 'rejected', reason: `${ref.field}: referenced ${requiresEstimate ? 'estimate' : 'document'} not found in this cell` }
    }
  }

  const encoded = canonicalFields(fields)
  const version = documentSchemas.find(schema => schema.type_name === type)!.type_version
  const [insert, selected] = await cell.batch([
    {
      sql: `INSERT INTO ${documents} (id, type, type_version, fields, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
      params: [id, type, String(version), encoded, created_at, updated_at],
    },
    { sql: `SELECT ${columns} FROM ${documents} WHERE id = ?`, params: [id] },
    ...refs.map(({ field, to }) => ({
      sql: `INSERT INTO ${cell.table('relations')} (from_doc, field, to_doc)
        SELECT id, ?, ? FROM ${documents} WHERE id = ? AND type = ? AND fields = ? AND created_at = ? AND updated_at = ?
        ON CONFLICT(from_doc, field) DO NOTHING`,
      params: [field, to, id, type, encoded, created_at, updated_at],
    })),
  ])
  if (insert.meta?.changes) return { id, status: 'inserted' }
  const row = selected.results?.[0]
  if (!row) throw new Error('Cell did not return the saved document')
  return compare(row)
}

export async function pushDocuments(cell: CellDatabase, values: unknown[]) {
  const results: PushResult[] = []
  const decoded = new Map<CloudDocument, number>()
  for (const [index, value] of values.entries()) {
    const document = decode(value)
    if (typeof document === 'string') {
      results[index] = { id: isRecord(value) && typeof value.id === 'string' ? value.id.slice(0, 128) : null, status: 'rejected', reason: document }
    } else {
      decoded.set(document, index)
    }
  }
  for (const document of dependencyOrder([...decoded.keys()])) {
    results[decoded.get(document)!] = await insertDocument(cell, document)
  }
  return results
}
