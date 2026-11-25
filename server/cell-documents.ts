import { canonicalFields, dependencyOrder, documentRefs, localSeedId, type CloudDocument, type PushResult } from '../src/core/sync-documents'
import { estimateSchema, invoiceSchema, validate } from '../src/core/validator'
import { customDefinitionType, customDocumentType, customRecordIssues } from '../src/core/custom-type'
import { revisionData, revisionRecordIssues, revisionTransitionIssue, revisionType, storageSchemas } from '../src/core/revision'
import type { DocumentRecord } from '../src/core/store'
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

function indexDocuments(cell: CellDatabase, id?: string) {
  const index = cell.table('index_values')
  const docs = cell.table('documents')
  const types = cell.table('types')
  return {
    sql: `INSERT INTO ${index} (doc_id, field, value)
      SELECT d.id, item.key, item.value FROM ${docs} AS d
      JOIN ${types} AS t ON t.name = d.type AND t.version = d.type_version
      CROSS JOIN json_each(json_patch(d.fields, json_object('타입', d.type))) AS item
      WHERE ${id === undefined ? `NOT EXISTS (
        SELECT 1 FROM ${index} AS indexed WHERE indexed.doc_id = d.id AND indexed.field = '타입'
      )` : 'd.id = ?'}
      AND item.type = 'text' AND (item.key = '타입' OR EXISTS (
        SELECT 1 FROM json_each(t.schema, '$.fields') AS f
        WHERE json_extract(f.value, '$.name') = item.key
          AND json_extract(f.value, '$.type') IN ('status', 'date', 'ref')
      ))
      ON CONFLICT(doc_id, field) DO NOTHING`,
    params: id === undefined ? [] : [id],
  }
}

export async function pullDocuments(cell: CellDatabase) {
  const [, result] = await cell.batch([
    indexDocuments(cell),
    { sql: `SELECT ${columns} FROM ${cell.table('documents')}
      WHERE type <> ? OR id IN (
        SELECT id FROM (
          SELECT id, ROW_NUMBER() OVER (PARTITION BY json_extract(fields, '$.원본')
            ORDER BY json_extract(fields, '$.차수') DESC, updated_at DESC, id DESC) AS position
          FROM ${cell.table('documents')} WHERE type = ?
        ) WHERE position = 1
      ) ORDER BY created_at DESC, id DESC`, params: [revisionType, revisionType] },
  ])
  return (result.results ?? []).map(parseRow)
}

export async function pullRevisions(cell: CellDatabase, id?: string) {
  const rows = await cell.rows(`SELECT ${columns} FROM ${cell.table('documents')} WHERE type = ?
    ${id ? "AND json_extract(fields, '$.원본') = ?" : ''}`, id ? [revisionType, `doc:${id}`] : [revisionType])
  return rows.map(parseRow)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString() === value
}

export function decode(value: unknown): CloudDocument | string {
  if (!isRecord(value)) return 'Document must be an object'
  const { id, type, fields, created_at, updated_at } = value
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return 'Invalid document ID'
  if (id === localSeedId) return 'The local project seed cannot be synced'
  if (typeof type !== 'string') return 'Unsupported document type'
  if (!isRecord(fields)) return 'Fields must be an object'
  const issues = fieldIssues(type, fields)
  if (issues.length) return issues.map(({ field, code, message }) => field ? `${field} (${code}): ${message}` : message).join(', ')
  if (!isTimestamp(created_at) || !isTimestamp(updated_at) || updated_at < created_at) return 'Invalid document timestamps'
  return { id, type, fields, created_at, updated_at }
}

export type DocumentIssue = { field: string | null; code: string; message: string }

export function fieldIssues(type: string, fields: unknown): DocumentIssue[] {
  const schema = storageSchemas.find(item => item.type_name === type)
  if (!schema) return [{ field: null, code: 'type', message: 'Unsupported document type' }]
  if (!isRecord(fields)) return [{ field: null, code: 'type', message: 'Fields must be an object' }]
  if (new TextEncoder().encode(JSON.stringify(fields)).length > maxFieldBytes) {
    return [{ field: null, code: 'size', message: 'Fields exceed 64 KiB' }]
  }
  const issues: DocumentIssue[] = Object.keys(fields)
    .filter(key => !schema.fields.some(field => field.name === key))
    .map(field => ({ field, code: 'unknown', message: 'Unknown field' }))
  for (const { field, code, items } of validate(schema.fields, fields)) {
    const message = code === 'required' ? 'This field is required'
      : code === 'status' ? `Expected one of: ${field.values?.join(', ')}`
      : code === 'word' ? 'Expected a short phrase of at most 40 characters'
      : `Expected a valid ${field.type} value`
    issues.push({ field: field.name, code, message: items?.length
      ? items.map(item => `Item ${item.index + 1}: invalid ${item.part}`).join('; ') : message })
  }
  for (const field of customRecordIssues(type, fields)) {
    issues.push({ field, code: 'type', message: 'Invalid custom definition or value' })
  }
  if (type === revisionType) {
    for (const field of revisionRecordIssues(fields)) issues.push({ field, code: 'type', message: 'Invalid revision snapshot' })
  }
  return issues
}

export async function referenceIssues(cell: CellDatabase, type: string, fields: CloudDocument['fields']) {
  const issues: DocumentIssue[] = []
  for (const ref of documentRefs(type, fields)) {
    const [target] = await cell.rows(`SELECT type, fields FROM ${cell.table('documents')} WHERE id = ?`, [ref.to])
    const revision = type === revisionType ? revisionData(fields) : undefined
    const referenceType = revision?.타입 ?? type
    const referenceField = revision ? ref.field.replace(/^snapshot:/, '') : ref.field
    const requiresEstimate = referenceType === invoiceSchema.type_name && referenceField === '근거견적'
    const requiresDefinition = referenceType === customDocumentType && referenceField === '타입정의'
    if (!target || (requiresEstimate && target.type !== estimateSchema.type_name)
      || (requiresDefinition && (target.type !== customDefinitionType
        || canonicalFields(JSON.parse(String(target.fields)).정의) !== canonicalFields((revision?.값 ?? fields).정의)))) {
      issues.push({ field: ref.field, code: 'reference', message: `referenced ${requiresEstimate ? 'estimate' : 'document'} not found in this cell` })
    }
  }
  return issues
}

export async function readTypedDocuments(cell: CellDatabase, type: string, id?: string, after?: string, limit = 50) {
  const table = cell.table('documents')
  const latest = `SELECT d.id, d.type, COALESCE(json_extract(head.fields, '$.값'), d.fields) AS fields,
    d.created_at, COALESCE(head.updated_at, d.updated_at) AS updated_at
    FROM ${table} AS d LEFT JOIN ${table} AS head ON head.id = (
      SELECT r.id FROM ${table} AS r WHERE r.type = ? AND json_extract(r.fields, '$.원본') = 'doc:' || d.id
      ORDER BY json_extract(r.fields, '$.차수') DESC, r.updated_at DESC, r.id DESC LIMIT 1
    )`
  if (id) {
    const [row] = await cell.rows(`${latest} WHERE d.type = ? AND d.id = ?`, [revisionType, type, id])
    return { document: row ? parseRow(row) : null }
  }
  const rows = await cell.rows(`${latest} WHERE d.type = ? AND d.id > ? ORDER BY d.id LIMIT ?`,
    [revisionType, type, after ?? '', String(limit + 1)])
  return { documents: rows.slice(0, limit).map(parseRow), next: rows.length > limit ? String(rows[limit - 1].id) : null }
}

function sameDocument(proposed: CloudDocument, stored: CloudDocument) {
  return proposed.type === stored.type && proposed.created_at === stored.created_at
    && proposed.updated_at === stored.updated_at && canonicalFields(proposed.fields) === canonicalFields(stored.fields)
}

export async function insertDocument(cell: CellDatabase, document: CloudDocument, fromDraft = false): Promise<PushResult> {
  const { id, type, fields, created_at, updated_at } = document
  const documents = cell.table('documents')
  const [existing] = await cell.rows(`SELECT ${columns} FROM ${documents} WHERE id = ?`, [id])
  const compare = (row: Record<string, unknown>): PushResult => sameDocument(document, parseRow(row))
    ? { id, status: 'skipped' }
    : { id, status: 'conflict', reason: 'Cell version retained' }
  if (existing) return fromDraft ? { id, status: 'conflict', reason: 'Document ID already exists' } : compare(existing)
  if (type === revisionType) {
    const revision = revisionData(fields)
    const ids = [revision.원본.slice(4), revision.이전.slice(4)]
    const mergedId = revision.합친개정?.slice(4)
    const requested = mergedId ? [...ids, mergedId] : ids
    const rows = await cell.rows(`SELECT ${columns} FROM ${documents} WHERE id IN (${requested.map(() => '?').join(', ')})`, requested)
    const targets = new Map(rows.map(row => {
      const doc = parseRow(row)
      const record: DocumentRecord = { id: doc.id, type: doc.type, fields: doc.fields, createdAt: doc.created_at, updatedAt: doc.updated_at }
      return [record.id, record]
    }))
    const root = targets.get(ids[0])
    const parent = targets.get(ids[1])
    const error = root && parent ? revisionTransitionIssue(root, parent, fields, mergedId ? targets.get(mergedId) : undefined) : 'parent'
    if (error) return { id, status: 'rejected', reason: error }
  }

  const refs = documentRefs(type, fields)
  const issues = await referenceIssues(cell, type, fields)
  if (issues.length) return { id, status: 'rejected', reason: issues.map(issue => `${issue.field}: ${issue.message}`).join(', ') }

  const encoded = canonicalFields(fields)
  const schema = storageSchemas.find(schema => schema.type_name === type)!
  const version = schema.type_version
  const drafts = cell.table('drafts')
  const values = [id, type, String(version), encoded, created_at, updated_at]
  const valueSql = fromDraft ? `SELECT ?, ?, ?, ?, ?, ? FROM ${drafts} WHERE id = ?` : 'VALUES (?, ?, ?, ?, ?, ?)'
  const typeStatements = [customDefinitionType, customDocumentType, revisionType].includes(type)
    // Cells created before custom types were introduced also need these storage schemas.
    ? [{
      sql: `INSERT INTO ${cell.table('types')} (name, version, schema) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`,
      params: [type, String(version), JSON.stringify(schema)],
    }] : []
  const [insert, selected] = (await cell.batch([
    ...typeStatements,
    {
      sql: `INSERT INTO ${documents} (id, type, type_version, fields, created_at, updated_at) ${valueSql} ON CONFLICT(id) DO NOTHING`,
      params: fromDraft ? [...values, id] : values,
    },
    { sql: `SELECT ${columns} FROM ${documents} WHERE id = ?`, params: [id] },
    indexDocuments(cell, id),
    ...refs.map(({ field, to }) => ({
      sql: `INSERT INTO ${cell.table('relations')} (from_doc, field, to_doc)
        SELECT id, ?, ? FROM ${documents} WHERE id = ? AND type = ? AND fields = ? AND created_at = ? AND updated_at = ?
        ON CONFLICT(from_doc, field) DO NOTHING`,
      params: [field, to, id, type, encoded, created_at, updated_at],
    })),
    ...(fromDraft ? [{
      sql: `DELETE FROM ${drafts} WHERE id = ? AND EXISTS (
        SELECT 1 FROM ${documents} WHERE id = ? AND type = ? AND fields = ? AND created_at = ? AND updated_at = ?
      )`,
      params: [id, id, type, encoded, created_at, updated_at],
    }] : []),
  ])).slice(typeStatements.length)
  if (insert.meta?.changes) return { id, status: 'inserted' }
  const row = selected.results?.[0]
  if (fromDraft && !row) return { id, status: 'rejected', reason: 'Draft is no longer pending' }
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
