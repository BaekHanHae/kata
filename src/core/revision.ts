import { tradeType } from './trade-review'
import type { DocumentRecord } from './store'
import { customDocumentDetails, customDocumentType, customRecordIssues, objectValue, storageSchemas as baseSchemas } from './custom-type'
import { validate, type Candidates, type Field } from './validator'

export const revisionType = '문서 개정'
export const revisionReasons = ['correction', 'request', 'other'] as const
export type RevisionReason = typeof revisionReasons[number]
export type Revision = {
  원본: string; 이전: string; 합친개정?: string; 차수: number; 작성자: string; 사유?: RevisionReason; 타입: string; 값: Candidates
}

const revisionFields: Field[] = [
  { name: '원본', type: 'ref', required: true }, { name: '이전', type: 'ref', required: true },
  { name: '합친개정', type: 'ref', required: false },
  { name: '차수', type: 'number', required: true }, { name: '작성자', type: 'text', required: true },
  { name: '사유', type: 'status', required: false, values: revisionReasons },
  { name: '타입', type: 'text', required: true }, { name: '값', type: 'object', required: true },
]
export const storageSchemas = [...baseSchemas, {
  type_name: revisionType, type_version: 1, page_budget_lines: 6, fields: revisionFields,
}]

export function editableFields(type: string, snapshot: Candidates) {
  if (type === customDocumentType) return customDocumentDetails(snapshot)?.definition.fields ?? []
  return baseSchemas.find(schema => schema.type_name === type)?.fields ?? []
}

export function editableValues(type: string, fields: Candidates) {
  return type === customDocumentType ? objectValue(fields.값) ?? {} : fields
}

export function valuesForRevision(record: DocumentRecord, values: Candidates): Candidates {
  return record.type === customDocumentType ? { ...record.fields, 값: values } : values
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, index) => sameValue(value, b[index]))
  const left = objectValue(a)
  const right = objectValue(b)
  return !!left && !!right && Object.keys(left).length === Object.keys(right).length
    && Object.keys(left).every(key => Object.hasOwn(right, key) && sameValue(left[key], right[key]))
}

export function diffFields(type: string, before: Candidates, after: Candidates) {
  const prior = editableValues(type, before)
  const next = editableValues(type, after)
  return editableFields(type, before).flatMap(field => {
    const oldValue = Object.hasOwn(prior, field.name) ? prior[field.name] : undefined
    const newValue = Object.hasOwn(next, field.name) ? next[field.name] : undefined
    return sameValue(oldValue, newValue) ? [] : [{ field, oldValue, newValue }]
  })
}

export function isImportant(field: Field) {
  return field.type === 'status' || field.type === 'items' || /금액|단가|합계|가격|기한/.test(field.name)
}

export function revisionData(fields: Candidates): Revision {
  return fields as Revision
}

export function revisionRecordIssues(fields: Candidates) {
  const r = revisionData(fields)
  if (!Number.isSafeInteger(r.차수) || r.차수 < 2 || typeof r.작성자 !== 'string' || !r.작성자.trim() || r.작성자.length > 128) return ['차수 / 작성자']
  const schema = baseSchemas.find(item => item.type_name === r.타입 && item.type_name !== '사용자 정의 타입')
  if (!schema || !objectValue(r.값)) return ['타입 / 값']
  return [...Object.keys(r.값).filter(key => !schema.fields.some(field => field.name === key)),
    ...validate(schema.fields, r.값).map(issue => issue.field.name), ...customRecordIssues(r.타입, r.값)]
}

export function revisionTransitionIssue(root: DocumentRecord, parent: DocumentRecord, fields: Candidates, merged?: DocumentRecord) {
  const r = revisionData(fields)
  const prior = parent.type === revisionType ? revisionData(parent.fields) : undefined
  const snapshot = prior?.값 ?? parent.fields
  if (root.type !== r.타입 || (prior ? prior.원본 !== r.원본 || prior.타입 !== r.타입 : parent.id !== root.id)
    || r.차수 !== (prior?.차수 ?? 1) + 1) return 'parent'
  if (r.합친개정 && (merged?.type !== revisionType || merged.id === parent.id
    || revisionData(merged.fields).원본 !== r.원본)) return 'parent'
  if (root.type === customDocumentType && (!sameValue(snapshot.정의, r.값.정의) || snapshot.타입정의 !== r.값.타입정의)) return 'definition'
  const changed = diffFields(root.type, snapshot, r.값)
  if (!changed.length && !r.합친개정) return 'unchanged'
  if (root.type === '청구서' && snapshot.상태 === '입금완료' && changed.some(item => item.field.type === 'items')) return 'locked'
  if (changed.some(item => isImportant(item.field)) !== !!r.사유) return 'reason'
}

export function mergeRevisions(root: DocumentRecord, current: DocumentRecord, other: DocumentRecord, revisions: DocumentRecord[]) {
  const records = new Map(revisions.map(record => [`doc:${record.id}`, record]))
  function ancestors(start: DocumentRecord) {
    const seen = new Set<DocumentRecord>()
    function visit(record: DocumentRecord) {
      if (seen.has(record)) return
      seen.add(record)
      const { 이전, 합친개정 } = revisionData(record.fields)
      for (const ref of [이전, 합친개정]) {
        const parent = ref && records.get(ref)
        if (parent) visit(parent)
      }
    }
    visit(start)
    return seen
  }
  const ours = ancestors(current)
  const common = [...ancestors(other)].filter(record => ours.has(record)).sort(compareRevisions).at(-1)
  const baseline = common ? revisionData(common.fields).값 : root.fields
  const left = revisionData(current.fields).값
  const right = revisionData(other.fields).값
  const changed = diffFields(root.type, baseline, left)
  const values = { ...editableValues(root.type, left) }
  const choices = diffFields(root.type, baseline, right).flatMap(change => {
    const own = changed.find(item => item.field.name === change.field.name)
    if (own) return sameValue(own.newValue, change.newValue) ? [] : [{ field: change.field, left: own.newValue, right: change.newValue }]
    if (change.newValue === undefined) delete values[change.field.name]
    else Object.defineProperty(values, change.field.name, { value: change.newValue, enumerable: true, configurable: true })
    return []
  })
  return { values: valuesForRevision({ ...root, fields: left }, values), choices }
}

export function compareRevisions(a: DocumentRecord, b: DocumentRecord) {
  return revisionData(a.fields).차수 - revisionData(b.fields).차수
    || a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id)
}

export function snapshotDocument(root: DocumentRecord, revision?: DocumentRecord): DocumentRecord {
  if (!revision) return root
  return { ...root, fields: revisionData(revision.fields).값, updatedAt: revision.updatedAt, revisionId: revision.id,
    review: revision.review, typeVersion: revision.review && tradeType(root.type) ? 2 : root.typeVersion }
}
