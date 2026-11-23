import type { DocumentRecord } from './store'
import { documentSchemas } from './validator'

export const localSeedId = 'project-kata'
// Each submitted record may use several D1 requests to look up and write its relations.
export const syncBatchSize = 10
export type CloudDocument = {
  id: string
  type: string
  fields: DocumentRecord['fields']
  created_at: string
  updated_at: string
}
export type PushResult = {
  id: string | null
  status: 'inserted' | 'skipped' | 'conflict' | 'rejected'
  reason?: string
}

export function documentRefs(type: string, fields: DocumentRecord['fields']) {
  const schema = documentSchemas.find(item => item.type_name === type)
  return (schema?.fields ?? []).flatMap(({ name, type }) => {
    const value = fields[name]
    return type === 'ref' && typeof value === 'string' && value.startsWith('doc:')
      ? [{ field: name, to: value.slice(4) }] : []
  })
}

export function dependencyOrder<T extends Pick<DocumentRecord, 'id' | 'type' | 'fields'>>(documents: T[]) {
  const remaining = new Map(documents.map(doc => [doc.id, doc]))
  const ordered: T[] = []
  const visited = new Set<T>()
  const visit = (doc: T) => {
    if (visited.has(doc)) return
    visited.add(doc)
    for (const { to } of documentRefs(doc.type, doc.fields)) {
      const target = remaining.get(to)
      if (target) visit(target)
    }
    ordered.push(doc)
  }
  for (const document of documents) visit(document)
  return ordered
}

export function canonicalFields(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
  })
}
