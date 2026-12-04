import { findBuiltinType } from './builtin-types'
import { cellEvidence, stable as canonicalFields, type Review } from './trade-review'
import type { DocumentRecord } from './store'
import { customDocumentDetails, customDocumentType } from './custom-type'
import { revisionData, revisionType } from './revision'

export const localSeedId = 'project-kata'
// Each submitted record may use several D1 requests to look up and write its relations.
export const syncBatchSize = 10
export type CloudDocument = {
  id: string
  type: string
  fields: DocumentRecord['fields']
  created_at: string
  updated_at: string
  review?: Review
  typeVersion?: number
}
export type PushResult = {
  id: string | null
  status: 'inserted' | 'skipped' | 'conflict' | 'rejected'
  reason?: string
}

export function documentRefs(type: string, fields: DocumentRecord['fields']): { field: string; to: string }[] {
  const schema = findBuiltinType(type)
  const refs = (schema?.fields ?? []).flatMap(({ name, type }) => {
    const value = fields[name]
    return type === 'ref' && typeof value === 'string' && value.startsWith('doc:')
      ? [{ field: name, to: value.slice(4) }] : []
  })
  const custom = type === customDocumentType ? customDocumentDetails(fields) : undefined
  if (type === revisionType) {
    const revision = revisionData(fields)
    return refs.concat(documentRefs(revision.타입, revision.값).map(ref => ({ ...ref, field: `snapshot:${ref.field}` })))
  }
  return refs.concat((custom?.definition.fields ?? []).flatMap(field => {
    const value = custom?.values[field.name]
    return field.type === 'ref' && typeof value === 'string' && value.startsWith('doc:')
      ? [{ field: `값:${field.name}`, to: value.slice(4) }] : []
  }))
}

export function replaceDocumentRef(type: string, fields: DocumentRecord['fields'], field: string, value: string) {
  if (type === revisionType && field.startsWith('snapshot:')) {
    const revision = revisionData(fields)
    const updated = { ...revision.값 }
    replaceDocumentRef(revision.타입, updated, field.slice(9), value)
    fields.값 = updated
  } else if (type === customDocumentType && field.startsWith('값:')) {
    fields.값 = { ...customDocumentDetails(fields)?.values, [field.slice(2)]: value }
  } else {
    fields[field] = value
  }
}

export function recordRefs(type: string, fields: DocumentRecord['fields'], review?: Review) {
  return documentRefs(type, fields).concat(cellEvidence(review).flatMap(({ field, index, evidence }) => {
    const prefix = 'evidence:' + field + ':' + index
    return [{ field: prefix + ':document', to: evidence.source.original },
      ...(evidence.source.version === 'base' ? [] : [{ field: prefix + ':revision', to: evidence.source.version }])]
  }))
}

export function dependencyOrder<T extends Pick<DocumentRecord, 'id' | 'type' | 'fields' | 'review'>>(documents: T[]) {
  const remaining = new Map(documents.map(doc => [doc.id, doc]))
  const ordered: T[] = []
  const visited = new Set<T>()
  const visit = (doc: T) => {
    if (visited.has(doc)) return
    visited.add(doc)
    for (const { to } of recordRefs(doc.type, doc.fields, doc.review)) {
      const target = remaining.get(to)
      if (target) visit(target)
    }
    ordered.push(doc)
  }
  for (const document of documents) visit(document)
  return ordered
}

export { canonicalFields }
