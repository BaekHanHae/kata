import { cellEvidenceIssue, tradeType, tradeValues, validReview } from './trade-review'
import { tradeIssue } from './trade-relations'
import type { DocumentRecord } from './store'
import { canonicalFields, recordRefs } from './sync-documents'
import { estimateSchema, invoiceSchema, previousTradeSchemas, validate } from './validator'
import { customDefinitionType, customDocumentType, customRecordIssues } from './custom-type'
import { revisionData, revisionRecordIssues, revisionTransitionIssue, revisionType, storageSchemas } from './revision'

const format = 'kata-cell'
const version = 2
const schemas = [...storageSchemas, ...previousTradeSchemas]
const validId = /^[a-zA-Z0-9_-]{1,128}$/

export type ImportFailure = {
  row: number
  id?: string
  reason: 'record' | 'duplicate' | 'schema' | 'fields' | 'missing' | 'dependency' | 'targetType' | 'cycle' | 'save'
  details?: string
}
export type ImportDocument = { row: number; record: DocumentRecord; refs: ReturnType<typeof recordRefs> }

const asObject = (value: unknown) =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined

function isTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString() === value
}

export function createCellArchive(records: DocumentRecord[]) {
  const documents = records.map(({ id, type, fields, createdAt, updatedAt, review, typeVersion }) => {
    const schema = schemas.find(item => item.type_name === type && item.type_version ===
      (typeVersion ?? (tradeType(type) ? (review ? 2 : 1) : 1)))
    if (!schema) throw new Error('Unsupported stored document type')
    const values = Object.fromEntries(schema.fields
      .filter(field => Object.hasOwn(fields, field.name))
      .map(field => [field.name, fields[field.name]]))
    return { id, type, fields: values, createdAt, updatedAt, typeVersion: schema.type_version, review }
  })
  return {
    format,
    version,
    types: schemas.filter(schema => documents.some(document => document.type === schema.type_name
      && document.typeVersion === schema.type_version)),
    // Superseded records are included with their original revision links.
    documents,
    relations: documents.flatMap(({ id, type, fields, review }) =>
      recordRefs(type, fields, review).map(({ field, to }) => ({ from: id, field, to }))),
  }
}

export class InvalidCellArchiveError extends Error {}

function readArchive(text: string) {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new InvalidCellArchiveError()
  }
  const data = asObject(parsed)
  if (data?.format !== format || data.version !== 1 && data.version !== version
    || !Array.isArray(data.types) || !Array.isArray(data.documents) || !Array.isArray(data.relations)) {
    throw new InvalidCellArchiveError()
  }
  return { types: data.types as unknown[], documents: data.documents as unknown[], relations: data.relations as unknown[],
    strict: data.version === version }
}

export function prepareArchiveImport(text: string) {
  const { types, documents, relations, strict } = readArchive(text)
  const definitions = new Set(types.map(canonicalFields))
  const occurrences = new Map<string, number>()
  for (const raw of documents) {
    const id = asObject(raw)?.id
    if (typeof id === 'string') occurrences.set(id, (occurrences.get(id) ?? 0) + 1)
  }

  const failures: ImportFailure[] = []
  const candidates = new Map<string, ImportDocument>()
  for (const [index, raw] of documents.entries()) {
    const data = asObject(raw)
    const id = typeof data?.id === 'string' && validId.test(data.id) ? data.id : undefined
    const item = { row: index + 1, id }
    if (!data || !id || typeof data.type !== 'string'
      || !isTimestamp(data.createdAt) || !isTimestamp(data.updatedAt) || data.updatedAt < data.createdAt) {
      failures.push({ ...item, reason: 'record' })
      continue
    }
    if ((occurrences.get(id) ?? 0) > 1) {
      failures.push({ ...item, reason: 'duplicate' })
      continue
    }
    const schema = schemas.find(item => item.type_name === data.type && item.type_version === data.typeVersion)
    if (!schema || schema.type_version !== data.typeVersion || !definitions.has(canonicalFields(schema))) {
      failures.push({ ...item, reason: 'schema', details: data.type })
      continue
    }
    const fields = asObject(data.fields)
    if (!fields || new TextEncoder().encode(JSON.stringify(fields)).length > 64 * 1024) {
      failures.push({ ...item, reason: 'fields' })
      continue
    }
    const allowed = new Set(schema.fields.map(field => field.name))
    const issues = [
      ...Object.keys(fields).filter(key => !allowed.has(key)),
      ...validate(schema.fields, fields).map(({ field, code }) => `${field.name} (${code})`),
      ...customRecordIssues(data.type, fields),
      ...(data.type === revisionType ? revisionRecordIssues(fields) : []),
    ]
    if (issues.length) {
      failures.push({ ...item, reason: 'fields', details: issues.join(', ') })
      continue
    }
    const subject = data.type === revisionType ? revisionData(fields) : undefined
    const review = data.review
    if (review !== undefined && !validReview(review, tradeValues(subject?.타입 ?? data.type, subject?.값 ?? fields))) {
      failures.push({ ...item, reason: 'fields', details: 'review metadata' })
      continue
    }
    const record = { id, type: data.type, fields, createdAt: data.createdAt, updatedAt: data.updatedAt,
      review, typeVersion: schema.type_version }
    candidates.set(id, { row: item.row, record, refs: recordRefs(record.type, fields, record.review) })
  }

  // References in fields are the source of truth. The relation list is derived from them on export.
  const dependents = new Map<string, string[]>()
  const remaining = new Map<string, number>()
  const ready: string[] = []
  for (const [id, { refs }] of candidates) {
    const dependencies = new Set(refs.map(ref => ref.to).filter(to => candidates.has(to)))
    remaining.set(id, dependencies.size)
    if (!dependencies.size) ready.push(id)
    for (const to of dependencies) {
      const recipients = dependents.get(to) ?? []
      recipients.push(id)
      dependents.set(to, recipients)
    }
  }

  const accepted = new Set<string>()
  const ordered: ImportDocument[] = []
  for (let index = 0; index < ready.length; index += 1) {
    const id = ready[index]
    const document = candidates.get(id)!
    const missing = document.refs.find(ref => !occurrences.has(ref.to))
    const failed = document.refs.find(ref => !accepted.has(ref.to))
    const wrongType = document.refs.find(ref => {
      const target = candidates.get(ref.to)?.record
      const revision = document.record.type === revisionType ? revisionData(document.record.fields) : undefined
      const type = revision?.타입 ?? document.record.type
      const values = revision?.값 ?? document.record.fields
      const field = revision ? ref.field.replace(/^snapshot:/, '') : ref.field
      if (type === invoiceSchema.type_name && field === '근거견적') return target?.type !== estimateSchema.type_name
      if (type === customDocumentType && field === '타입정의') return target?.type !== customDefinitionType
        || canonicalFields(target.fields.정의) !== canonicalFields(values.정의)
      return false
    })
    const revision = document.record.type === revisionType ? revisionData(document.record.fields) : undefined
    const root = revision && candidates.get(revision.원본.slice(4))?.record
    const parent = revision && candidates.get(revision.이전.slice(4))?.record
    const merged = revision?.합친개정 && candidates.get(revision.합친개정.slice(4))?.record
    const invalidRevision = root && parent && revisionTransitionIssue(root, parent, document.record.fields, merged || undefined)
    const issue = missing ? { reason: 'missing' as const, ref: missing }
      : failed ? { reason: 'dependency' as const, ref: failed }
      : wrongType ? { reason: 'targetType' as const, ref: wrongType } : undefined
    const previous = parent?.type === revisionType && root ? {
      ...root, fields: revisionData(parent.fields).값, review: parent.review,
    } : parent
    const entry = document.record
    const trade = revision && root ? { ...entry, id: root.id, type: revision.타입, fields: revision.값 } : entry
    const targets = new Map([...candidates].map(([id, item]) => [id, item.record]))
    const invalidTrade = cellEvidenceIssue(entry.review, targets) ?? tradeIssue(trade, targets, previous)
    if (issue) failures.push({ row: document.row, id, reason: issue.reason, details: `${issue.ref.field} → ${issue.ref.to}` })
    else if (invalidRevision || invalidTrade) failures.push({
      row: document.row, id, reason: 'fields', details: invalidRevision || invalidTrade || undefined,
    })
    else {
      ordered.push(document)
      accepted.add(id)
    }
    for (const dependent of dependents.get(id) ?? []) {
      const count = remaining.get(dependent)! - 1
      remaining.set(dependent, count)
      if (!count) ready.push(dependent)
    }
  }
  for (const [id, count] of remaining) {
    if (count) failures.push({ row: candidates.get(id)!.row, id, reason: 'cycle' })
  }
  if (strict && !failures.length) {
    const projection = createCellArchive(ordered.map(item => item.record))
    const sorted = (list: unknown[]) => list.map(canonicalFields).sort()
    if (canonicalFields(sorted(relations)) !== canonicalFields(sorted(projection.relations))
      || canonicalFields(sorted(types)) !== canonicalFields(sorted(projection.types))) throw new InvalidCellArchiveError()
  }
  return { ordered, failures, originalIds: new Set(occurrences.keys()) }
}
