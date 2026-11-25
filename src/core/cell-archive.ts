import type { DocumentRecord } from './store'
import { canonicalFields, documentRefs } from './sync-documents'
import { estimateSchema, invoiceSchema, validate } from './validator'
import { customDefinitionType, customDocumentType, customRecordIssues } from './custom-type'
import { revisionData, revisionRecordIssues, revisionTransitionIssue, revisionType, storageSchemas } from './revision'

const format = 'kata-cell'
const version = 1
const validId = /^[a-zA-Z0-9_-]{1,128}$/

export type ImportFailure = {
  row: number
  id?: string
  reason: 'record' | 'duplicate' | 'schema' | 'fields' | 'missing' | 'dependency' | 'targetType' | 'cycle' | 'save'
  details?: string
}
export type ImportDocument = { row: number; record: DocumentRecord; refs: ReturnType<typeof documentRefs> }

const asObject = (value: unknown) =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined

function isTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString() === value
}

export function createCellArchive(records: DocumentRecord[]) {
  const documents = records.map(({ id, type, fields, createdAt, updatedAt }) => {
    const schema = storageSchemas.find(item => item.type_name === type)
    if (!schema) throw new Error('Unsupported stored document type')
    const values = Object.fromEntries(schema.fields
      .filter(field => Object.hasOwn(fields, field.name))
      .map(field => [field.name, fields[field.name]]))
    return { id, type, fields: values, createdAt, updatedAt, typeVersion: schema.type_version }
  })
  return {
    format,
    version,
    types: storageSchemas.filter(schema => ![customDefinitionType, customDocumentType, revisionType].includes(schema.type_name)
      || documents.some(document => document.type === schema.type_name)),
    // Superseded records are included with their original revision links.
    documents,
    relations: documents.flatMap(({ id, type, fields }) =>
      documentRefs(type, fields).map(({ field, to }) => ({ from: id, field, to }))),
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
  if (data?.format !== format || data.version !== version
    || !Array.isArray(data.types) || !Array.isArray(data.documents) || !Array.isArray(data.relations)) {
    throw new InvalidCellArchiveError()
  }
  return { types: data.types as unknown[], documents: data.documents as unknown[] }
}

export function prepareArchiveImport(text: string) {
  const { types, documents } = readArchive(text)
  const supported = new Map(storageSchemas.map(schema => [schema.type_name, schema]))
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
    const schema = supported.get(data.type)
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
    const record = { id, type: data.type, fields, createdAt: data.createdAt, updatedAt: data.updatedAt }
    candidates.set(id, { row: item.row, record, refs: documentRefs(record.type, fields) })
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
      if (document.record.type === invoiceSchema.type_name && ref.field === '근거견적') {
        return target?.type !== estimateSchema.type_name
      }
      if (document.record.type === customDocumentType && ref.field === '타입정의') {
        return target?.type !== customDefinitionType
          || canonicalFields(target.fields.정의) !== canonicalFields(document.record.fields.정의)
      }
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
    if (issue) failures.push({ row: document.row, id, reason: issue.reason, details: `${issue.ref.field} → ${issue.ref.to}` })
    else if (invalidRevision) failures.push({ row: document.row, id, reason: 'fields', details: invalidRevision })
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
  return { ordered, failures, originalIds: new Set(occurrences.keys()) }
}
