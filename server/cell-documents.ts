import { lookupFields, resolveLookup, type LookupValues } from '../src/core/document-lookups'
import { invoiceMoneyIssue } from '../src/core/invoice-money'
import { invoiceMoneySnapshot } from './invoice-payments'
import { findBuiltinType, lookupInvoiceSchema } from '../src/core/builtin-types'
import { prepareArchiveImport } from '../src/core/cell-archive'
import { cellEvidence, cellEvidenceIssue, confirmedTrade, taxIssue, reviewVersion, tradeType, tradeValues, usableTrade, validReview } from '../src/core/trade-review'
import { tradeIssue } from '../src/core/trade-relations'
import { canonicalFields, dependencyOrder, documentRefs, recordRefs, localSeedId, type CloudDocument, type PushResult } from '../src/core/sync-documents'
import { estimateSchema, invoiceSchema, validate, type Field } from '../src/core/validator'
import { customDefinitionType, customDocumentType, customRecordIssues, definitionError, latestDefinitions } from '../src/core/custom-type'
import { revisionData, revisionRecordIssues, revisionTransitionIssue, revisionType } from '../src/core/revision'
import type { DocumentRecord } from '../src/core/store'
import type { CellDatabase } from './cell-storage'

const maxFieldBytes = 64 * 1024
const columns = 'id, type, fields, created_at, updated_at, type_version'

function parseRow(row: Record<string, unknown>): CloudDocument {
  const { _kataReview: review, ...fields } = JSON.parse(String(row.fields))
  return {
    id: String(row.id),
    type: String(row.type),
    fields, review, typeVersion: Number(row.type_version),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

export function indexDocuments(cell: CellDatabase, id?: string) {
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

export async function pullDocuments(cell: CellDatabase, refreshIndex = true) {
  const results = await cell.batch([
    ...(refreshIndex ? [indexDocuments(cell)] : []),
    { sql: `SELECT ${columns} FROM ${cell.table('documents')}
      WHERE type <> ? OR id IN (
        SELECT id FROM (
          SELECT id, ROW_NUMBER() OVER (PARTITION BY json_extract(fields, '$.원본')
            ORDER BY json_extract(fields, '$.차수') DESC, updated_at DESC, id DESC) AS position
          FROM ${cell.table('documents')} WHERE type = ?
        ) WHERE position = 1
      ) ORDER BY created_at DESC, id DESC`, params: [revisionType, revisionType] },
  ])
  return (results.at(-1)!.results ?? []).map(parseRow)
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
  const { id, type, fields, created_at, updated_at, review, typeVersion } = value
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return 'Invalid document ID'
  if (id === localSeedId) return 'The local project seed cannot be synced'
  if (typeof type !== 'string') return 'Unsupported document type'
  if (!isRecord(fields)) return 'Fields must be an object'
  const issues = fieldIssues(type, fields)
  if (issues.length) return issues.map(({ field, code, message }) => field ? `${field} (${code}): ${message}` : message).join(', ')
  if (!isTimestamp(created_at) || !isTimestamp(updated_at) || updated_at < created_at) return 'Invalid document timestamps'
  const schema = findBuiltinType(type)!
  const version = typeVersion ?? schema.type_version
  const pinned = typeof version === 'number' && findBuiltinType(type, version)
  if (!pinned || version !== schema.type_version &&
    !Object.keys(fields).every(key => pinned.fields.some(field => field.name === key))) {
    return 'Invalid type version'
  }
  const subject = type === revisionType ? revisionData(fields) : undefined
  if (review !== undefined && (!validReview(review, tradeValues(subject?.타입 ?? type, subject?.값 ?? fields))
    || new TextEncoder().encode(JSON.stringify(review)).length > 256 * 1024)) return 'Invalid field review'
  return { id, type, fields, created_at, updated_at, review, typeVersion: version }
}

export type DocumentIssue = { field: string | null; code: string; message: string }

export function fieldIssues(type: string, fields: unknown): DocumentIssue[] {
  const schema = type === lookupInvoiceSchema.type_name ? lookupInvoiceSchema : findBuiltinType(type)
  if (!schema) return [{ field: null, code: 'type', message: 'Unsupported document type' }]
  if (!isRecord(fields)) return [{ field: null, code: 'type', message: 'Fields must be an object' }]
  if (new TextEncoder().encode(JSON.stringify(fields)).length > maxFieldBytes) {
    return [{ field: null, code: 'size', message: 'Fields exceed 64 KiB' }]
  }
  const issues: DocumentIssue[] = Object.keys(fields)
    .filter(key => !schema.fields.some(field => field.name === key))
    .map(field => ({ field, code: 'unknown', message: 'Unknown field' }))
  if (tradeType(type) && Object.hasOwn(fields, '소비세') && (!Number.isSafeInteger(fields.소비세) || Number(fields.소비세) < 0)) {
    issues.push({ field: '소비세', code: 'type', message: 'Expected a non-negative integer JPY tax amount' })
  }
  for (const { field, code, items } of validate(schema.fields, fields)) {
    const message = code === 'required' ? 'This field is required'
      : code === 'read-only' ? 'Lookup fields are read-only'
      : code === 'status' ? `Expected one of: ${field.values?.join(', ')}`
      : code === 'word' ? 'Expected a short phrase of at most 40 characters'
      : `Expected a valid ${field.type} value`
    issues.push({ field: field.name, code, message: items?.length
      ? items.map(item => `Item ${item.index + 1}: invalid ${item.part}`).join('; ') : message })
  }
  for (const field of customRecordIssues(type, fields)) {
    const problem = field === '정의' ? definitionError(fields.정의, undefined, true) : undefined
    issues.push({ field, code: 'type', message: problem && !['name', 'field', 'choices'].includes(problem)
      ? problem : 'Invalid custom definition or value' })
  }
  if (type === revisionType) {
    for (const field of revisionRecordIssues(fields)) issues.push({ field, code: 'type', message: 'Invalid revision snapshot' })
  }
  return issues
}

async function cellCustomTypes(cell: CellDatabase) {
  const rows = await cell.rows(`SELECT ${columns} FROM ${cell.table('documents')} WHERE type = ?`, [customDefinitionType])
  return new Map(latestDefinitions(rows.map(row => {
    const doc = parseRow(row)
    return { ...doc, createdAt: doc.created_at, updatedAt: doc.updated_at }
  })).map(({ definition }) => [definition.key, definition]))
}

export async function referenceIssues(cell: CellDatabase, type: string, fields: CloudDocument['fields']) {
  const issues: DocumentIssue[] = []
  if (type === customDefinitionType && isRecord(fields.정의) && Array.isArray(fields.정의.fields)
    && fields.정의.fields.some(field => field?.type === 'lookup')) {
    const definitions = await cellCustomTypes(cell)
    const problem = definitionError(fields.정의, key => definitions.get(key))
    if (problem) issues.push({ field: '정의', code: 'type', message: problem })
  }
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

async function evidenceReferenceIssue(cell: CellDatabase, review: CloudDocument['review']) {
  const ids = [...new Set(cellEvidence(review).flatMap(({ evidence }) => [evidence.source.original,
    ...(evidence.source.version === 'base' ? [] : [evidence.source.version])]))]
  if (!ids.length) return
  const targets = new Map()
  for (let start = 0; start < ids.length; start += 30) {
    const batch = ids.slice(start, start + 30)
    const rows = await cell.rows(`SELECT ${columns} FROM ${cell.table('documents')}
      WHERE id IN (${batch.map(() => '?').join(', ')})`, batch)
    for (const row of rows) {
      const target = parseRow(row)
      targets.set(target.id, target)
    }
  }
  return cellEvidenceIssue(review, targets)
}

export async function findDocument(cell: CellDatabase, id: string) {
  const [row] = await cell.rows(`SELECT ${columns} FROM ${cell.table('documents')} WHERE id = ?`, [id])
  return row ? parseRow(row) : undefined
}

export async function tradeReferenceIssue(cell: CellDatabase, document: CloudDocument, prior?: DocumentRecord) {
  const revision = document.type === revisionType ? revisionData(document.fields) : undefined
  const type = revision?.타입 ?? document.type
  const fields = revision?.값 ?? document.fields
  if (type !== '청구서' || !document.review) return
  const ids = [fields.근거견적, fields.견적개정, fields.원청구].filter((id): id is string => typeof id === 'string').map(id => id.slice(4))
  const targets = (await Promise.all(ids.map(id => findDocument(cell, id)))).filter(target => target !== undefined)
  return tradeIssue({ id: revision?.원본.slice(4) ?? document.id, type, fields, review: document.review },
    new Map(targets.map(target => [target.id, target])), prior)
}

export async function cellHasInvoiceLookups(cell: CellDatabase) {
  const [row] = await cell.rows(`SELECT 1 FROM ${cell.table('types')} WHERE name = ? AND version = ?`,
    [lookupInvoiceSchema.type_name, String(lookupInvoiceSchema.type_version)])
  return !!row
}

function lookupRows(cell: CellDatabase, selection: string, params: string[]) {
  const table = cell.table('documents')
  const types = cell.table('types')
  return cell.rows(`WITH revisions AS MATERIALIZED (
    SELECT fields, updated_at, json_extract(fields, '$.원본') AS root_ref,
      ROW_NUMBER() OVER (PARTITION BY json_extract(fields, '$.원본')
        ORDER BY json_extract(fields, '$.차수') DESC, updated_at DESC, id DESC) AS position
    FROM ${table} WHERE type = ?
  ), latest AS NOT MATERIALIZED (
    SELECT d.id, d.type,
      CASE WHEN d.type IN ('견적서', '청구서') AND json_type(head.fields, '$._kataReview') = 'object'
        THEN MAX(2, d.type_version) ELSE d.type_version END AS type_version,
      CASE WHEN head.root_ref IS NULL THEN d.fields
        ELSE json_set(json_extract(head.fields, '$.값'), '$._kataReview', json_extract(head.fields, '$._kataReview')) END AS fields,
      d.created_at, COALESCE(head.updated_at, d.updated_at) AS updated_at
    FROM ${table} AS d LEFT JOIN revisions AS head ON head.root_ref = 'doc:' || d.id AND head.position = 1
  ), sources AS MATERIALIZED (
    SELECT doc.*, t.schema FROM latest AS doc JOIN ${types} AS t ON t.name = doc.type AND t.version = doc.type_version
    ${selection}
  ), target_ids AS (
    SELECT DISTINCT substr(ref.value, 5) AS id FROM sources AS source
    CROSS JOIN json_each(${lookupDeclarations('source', 'source.schema')}) AS declaration
    CROSS JOIN json_each(CASE WHEN source.type = '${customDocumentType}' THEN json_extract(source.fields, '$.값')
      ELSE source.fields END) AS ref
    WHERE json_extract(declaration.value, '$.type') = 'lookup'
      AND json_extract(declaration.value, '$.lookup.ref_field') = ref.key
      AND ref.type = 'text' AND substr(ref.value, 1, 4) = 'doc:'
  )
  SELECT 0 AS lookup_target, source.* FROM sources AS source
  UNION ALL
  SELECT 1, target.*, t.schema FROM target_ids AS ids JOIN latest AS target ON target.id = ids.id
    JOIN ${types} AS t ON t.name = target.type AND t.version = target.type_version`,
  [revisionType, ...params])
}

function lookupDeclarations(doc: string, schema: string) {
  return `CASE WHEN ${doc}.type = '${customDocumentType}' THEN json_extract(${doc}.fields, '$.정의.fields')
    ELSE json_extract(${schema}, '$.fields') END`
}

function parseLookupRow(row: Record<string, unknown>) {
  return { ...parseRow(row), schema: JSON.parse(String(row.schema)) as { fields: Field[]; type_version: number } }
}

async function splitLookupRows(cell: CellDatabase, rows: Record<string, unknown>[]) {
  const sources: ReturnType<typeof parseLookupRow>[] = []
  const targets = new Map<string, ReturnType<typeof parseLookupRow>>()
  for (const row of rows) {
    const doc = parseLookupRow(row)
    if (row.lookup_target === 1) targets.set(doc.id, doc)
    else sources.push(doc)
  }
  const definitions = [...targets.values()].some(target => target.type === customDocumentType)
    ? await cellCustomTypes(cell) : undefined
  return {
    sources,
    lookups: (documents: typeof sources): Record<string, LookupValues> => Object.fromEntries(documents.flatMap(source => {
      const { fields, values } = lookupFields(source)
      return fields.length ? [[source.id, Object.fromEntries(fields.map(field => [field.name,
        resolveLookup(field, values, ref => targets.get(ref), key => definitions?.get(key))]))]] : []
    })),
  }
}

export async function readDocumentLookups(cell: CellDatabase, id?: string) {
  const rows = await lookupRows(cell, `WHERE ${id ? 'doc.id = ? AND ' : ''}EXISTS (
    SELECT 1 FROM json_each(${lookupDeclarations('doc', 't.schema')}) WHERE json_extract(value, '$.type') = 'lookup'
  )`, id ? [id] : [])
  const { sources, lookups } = await splitLookupRows(cell, rows)
  return lookups(sources)
}

export async function readTypedDocuments(cell: CellDatabase, type: string, id?: string, after?: string, limit = 50) {
  const rows = await lookupRows(cell, id ? 'WHERE doc.type = ? AND doc.id = ?'
    : 'WHERE doc.type = ? AND doc.id > ? ORDER BY doc.id LIMIT ?',
    [type, ...(id ? [id] : [after ?? '', String(limit + 1)])])
  const { sources, lookups } = await splitLookupRows(cell, rows)
  sources.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const visible = sources.slice(0, limit).filter(doc => usableTrade(doc.type, doc.fields, doc.review))
  const values = lookups(visible)
  const documents = visible.map(({ schema: _schema, ...doc }) => Object.hasOwn(values, doc.id)
    ? { ...doc, lookups: values[doc.id] } : doc)
  if (id) return { document: documents[0] ?? null }
  return { documents, next: sources.length > limit ? sources[limit - 1].id : null }
}

function sameDocument(proposed: CloudDocument, stored: CloudDocument) {
  return proposed.type === stored.type && proposed.created_at === stored.created_at
    && proposed.updated_at === stored.updated_at && proposed.typeVersion === stored.typeVersion
    && canonicalFields(proposed.fields) === canonicalFields(stored.fields)
    && canonicalFields(proposed.review) === canonicalFields(stored.review)
}

export function revisionHeadGuard(cell: CellDatabase, rootId: string) {
  const docs = cell.table('documents')
  return { sql: `COALESCE((SELECT id FROM ${docs} WHERE type=?
    AND json_extract(fields, '$.원본')=?
    ORDER BY json_extract(fields, '$.차수') DESC, updated_at DESC, id DESC LIMIT 1), ?)`,
    params: [revisionType, 'doc:' + rootId, rootId] }
}

export async function insertDocument(cell: CellDatabase, document: CloudDocument, draftFields?: string, restoring = false,
  exchange?: { version: string; next: string; state: string },
  revisionBase?: { rootId: string; id: string }): Promise<PushResult> {
  const { id, type, fields, created_at, updated_at } = document
  const documents = cell.table('documents')
  const [existing] = await cell.rows(`SELECT ${columns} FROM ${documents} WHERE id = ?`, [id])
  const compare = (row: Record<string, unknown>): PushResult => sameDocument(document, parseRow(row))
    ? { id, status: 'skipped' }
    : { id, status: 'conflict', reason: 'Cell version retained' }
  if (existing) return compare(existing)
  const fromDraft = draftFields !== undefined
  const subject = type === revisionType ? revisionData(fields) : undefined
  const valueType = subject?.타입 ?? type
  const valueFields = subject?.값 ?? fields
  if (document.review && document.review.version !== await reviewVersion(valueFields)) {
    return { id, status: 'rejected', reason: 'stale-confirmation' }
  }
  if (!restoring && valueFields.상태 !== '취소') {
    const issue = taxIssue(valueType, valueFields)
    if (issue) return { id, status: 'rejected', reason: issue }
  }
  const restoringLegacy = restoring && !document.review && (subject ? !Object.hasOwn(valueFields, '소비세') : document.typeVersion === 1)
  if (tradeType(valueType) && !restoringLegacy && !confirmedTrade(valueType, valueFields, document.review)) {
    return { id, status: 'rejected', reason: 'unconfirmed-fields' }
  }
  let prior: DocumentRecord | undefined
  if (type === revisionType) {
    const revision = revisionData(fields)
    const ids = [revision.원본.slice(4), revision.이전.slice(4)]
    const mergedId = revision.합친개정?.slice(4)
    const requested = mergedId ? [...ids, mergedId] : ids
    const rows = await cell.rows(`SELECT ${columns} FROM ${documents} WHERE id IN (${requested.map(() => '?').join(', ')})`, requested)
    const targets = new Map(rows.map(row => {
      const doc = parseRow(row)
      const record: DocumentRecord = { id: doc.id, type: doc.type, fields: doc.fields, createdAt: doc.created_at, updatedAt: doc.updated_at, review: doc.review }
      return [record.id, record]
    }))
    const root = targets.get(ids[0])
    const parent = targets.get(ids[1])
    const error = root && parent ? revisionTransitionIssue(root, parent, fields, mergedId ? targets.get(mergedId) : undefined) : 'parent'
    if (error || restoringLegacy && (root?.review || parent?.review)) {
      return { id, status: 'rejected', reason: error ?? 'legacy-revision-of-reviewed-document' }
    }
    if (parent) prior = parent.type === revisionType && root
      ? { ...root, fields: revisionData(parent.fields).값, review: parent.review } : parent
  }

  const refs = recordRefs(type, fields, document.review)
  const issues = await referenceIssues(cell, type, fields)
  if (issues.length) return { id, status: 'rejected', reason: issues.map(issue => `${issue.field}: ${issue.message}`).join(', ') }

  const tradeProblem = await evidenceReferenceIssue(cell, document.review) ?? await tradeReferenceIssue(cell, document, prior)
  if (tradeProblem) return { id, status: 'rejected', reason: tradeProblem }
  const needsMoneySnapshot = valueType === '청구서' || cellEvidence(document.review).length > 0
  const money = !restoring && document.review && needsMoneySnapshot ? await invoiceMoneySnapshot(cell) : undefined
  if (money) {
    const issue = invoiceMoneyIssue({ id: subject?.원본.slice(4) ?? id,
      type: valueType, fields: valueFields, review: document.review }, money.records, money.payments)
    if (issue) return { id, status: 'rejected', reason: issue }
  }
  const encoded = canonicalFields(document.review ? { ...fields, _kataReview: document.review } : fields)
  const schema = findBuiltinType(type, document.typeVersion)
  if (!schema || (schema === lookupInvoiceSchema && !await cellHasInvoiceLookups(cell))) {
    return { id, status: 'rejected', reason: 'Invalid type version for this cell' }
  }
  const version = schema.type_version
  const drafts = cell.table('drafts')
  const values = [id, type, String(version), encoded, created_at, updated_at]
  const exchangeTable = cell.table('document_exchange')
  const head = revisionBase && revisionHeadGuard(cell, revisionBase.rootId)
  const guarded = money ? ` AND ${money.guard}` : ''
  const valueSql = exchange
    ? `SELECT ?, ?, ?, ?, ?, ? FROM ${exchangeTable} WHERE id = 1 AND version = ?${guarded}`
    : fromDraft ? `SELECT ?, ?, ?, ?, ?, ? FROM ${drafts} WHERE id = ? AND fields = ?${guarded}`
      : head ? `SELECT ?, ?, ?, ?, ?, ? WHERE ${head.sql}=?${guarded}`
        : money ? `SELECT ?, ?, ?, ?, ?, ? WHERE ${money.guard}` : 'VALUES (?, ?, ?, ?, ?, ?)'
  const results = await cell.batch([
    ...(exchange ? [{
      sql: `UPDATE ${exchangeTable} SET version = ?, state = ? WHERE id = 1 AND version = ?${guarded}`,
      params: [exchange.next, exchange.state, exchange.version, ...money?.params ?? []],
    }] : []),
    {
      sql: `INSERT INTO ${documents} (id, type, type_version, fields, created_at, updated_at) ${valueSql} ${exchange ? '' : 'ON CONFLICT(id) DO NOTHING'}`,
      params: [...(exchange ? [...values, exchange.next] : fromDraft ? [...values, id, draftFields!]
        : head ? [...values, ...head.params, revisionBase!.id] : values), ...money?.params ?? []],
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
      sql: `DELETE FROM ${drafts} WHERE id = ? AND fields = ? AND EXISTS (
        SELECT 1 FROM ${documents} WHERE id = ? AND type = ? AND fields = ? AND created_at = ? AND updated_at = ?
      )`,
      params: [id, draftFields!, id, type, encoded, created_at, updated_at],
    }] : []),
  ])
  const [insert, selected] = results.slice(exchange ? 1 : 0)
  if (exchange && !results[0].meta?.changes) return { id, status: 'conflict', reason: 'exchange-version' }
  if (insert.meta?.changes) return { id, status: 'inserted' }
  const row = selected.results?.[0]
  if (fromDraft && !row) return { id, status: 'rejected', reason: 'Draft is no longer pending' }
  if (!row && head) return { id, status: 'conflict', reason: 'stale-base-revision' }
  if (!row && money) return { id, status: 'conflict', reason: 'invoice-concurrent-write' }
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

export async function restoreDocuments(cell: CellDatabase, text: string) {
  const { ordered, failures } = prepareArchiveImport(text)
  if (failures.length) return { verified: false, results: [], failures }
  const results: PushResult[] = []
  const expected: CloudDocument[] = []
  const accepted = new Set<string>([localSeedId])
  for (const { record, refs } of ordered) {
    if (record.id === localSeedId) continue
    const decoded = decode({ id: record.id, type: record.type, fields: record.fields, review: record.review,
      typeVersion: record.typeVersion, created_at: record.createdAt, updated_at: record.updatedAt })
    const missing = refs.find(ref => !accepted.has(ref.to))
    if (typeof decoded === 'string' || missing) {
      results.push({ id: record.id, status: 'rejected', reason: missing ? 'restore-dependency' : String(decoded) })
      continue
    }
    const result = await insertDocument(cell, decoded, undefined, true)
    results.push(result)
    if (result.status === 'inserted' || result.status === 'skipped') {
      accepted.add(record.id)
      expected.push(decoded)
    }
  }
  let verified = results.length === expected.length
  if (verified) for (const record of expected) {
    const stored = await findDocument(cell, record.id)
    const rows = await cell.rows(`SELECT field, to_doc FROM ${cell.table('relations')} WHERE from_doc = ?`, [record.id])
    const relations = rows.map(({ field, to_doc }) => canonicalFields({ field, to: to_doc })).sort()
    const wanted = recordRefs(record.type, record.fields, record.review).map(canonicalFields).sort()
    if (!stored || !sameDocument(record, stored) || canonicalFields(relations) !== canonicalFields(wanted)) {
      verified = false
      break
    }
  }
  return { verified, results, failures }
}
