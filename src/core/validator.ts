import workOrder from '../../schema-work-order.json'
import project from '../../schema-project.json'
import estimate from '../../schema-estimate.json'
import invoice from '../../schema-invoice.json'

export type FieldType = 'word' | 'person' | 'date' | 'status' | 'list' | 'ref' | 'text' | 'items' | 'number' | 'object'
export type Field = {
  name: string
  type: FieldType
  required: boolean
  values?: readonly string[]
}

export const workOrderSchema = { ...workOrder, fields: workOrder.fields as Field[] }
export const projectSchema = { ...project, fields: project.fields as Field[] }
export const previousTradeSchemas = [estimate, invoice].map(schema => ({ ...schema, fields: schema.fields as Field[] }))
const tax: Field = { name: '소비세', type: 'number', required: false }
export const estimateSchema = { ...estimate, type_version: 2, fields: [...estimate.fields as Field[], tax] }
export const invoiceSchema = { ...invoice, type_version: 2, fields: [
  ...invoice.fields.map(field => field.name === '상태' ? { ...field, values: [...(field.values ?? []), '취소'] } : field) as Field[],
  tax, { name: '거래근거', type: 'ref', required: false }, { name: '원청구', type: 'ref', required: false },
  { name: '견적개정', type: 'ref', required: false },
  { name: '연결사유', type: 'text', required: false },
] as Field[] }
export const draftSchemas = { workOrder: workOrderSchema, estimate: estimateSchema, invoice: invoiceSchema }
export const documentSchemas = [...Object.values(draftSchemas), projectSchema]
export type DraftType = keyof typeof draftSchemas
export type EstimateItem = { 품목: string; 단가: number; 수량: number }
export function isItemQuantity(value: unknown): value is number {
  return typeof value === 'number' && value > 0 && value <= Number.MAX_SAFE_INTEGER
}
type ItemIssue = { index: number; part: keyof EstimateItem | 'format' }
export type Candidates = Record<string, unknown>
export type FieldIssue = {
  field: Field
  code: 'required' | 'type' | 'status' | 'word' | 'reference'
  items?: ItemIssue[]
}

function validateItems(value: unknown[]): ItemIssue[] {
  return value.flatMap((item, index): ItemIssue[] => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [{ index, part: 'format' }]
    if (Object.keys(item).some(key => !['품목', '단가', '수량'].includes(key))) return [{ index, part: 'format' }]
    const { 품목, 단가, 수량 } = item as Partial<EstimateItem>
    const issues: ItemIssue[] = []
    if (typeof 품목 !== 'string' || !품목.trim() || [...품목.trim()].length > 40) issues.push({ index, part: '품목' })
    if (typeof 단가 !== 'number' || !Number.isSafeInteger(단가)) issues.push({ index, part: '단가' })
    if (!isItemQuantity(수량)) issues.push({ index, part: '수량' })
    return issues
  })
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function validate(fields: readonly Field[], candidates: Candidates): FieldIssue[] {
  const issues: FieldIssue[] = []
  for (const field of fields) {
    const value = Object.hasOwn(candidates, field.name) ? candidates[field.name] : undefined
    const empty = value == null || (typeof value === 'string' && !value.trim())
      || (Array.isArray(value) && value.length === 0)
    if (empty) {
      if (field.required) issues.push({ field, code: 'required' })
      continue
    }
    if (field.type === 'list') {
      if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && item.trim())) {
        issues.push({ field, code: 'type' })
      }
      continue
    }
    if (field.type === 'number' || field.type === 'object') {
      const valid = field.type === 'number' ? typeof value === 'number' && Number.isFinite(value)
        : typeof value === 'object' && !Array.isArray(value)
      if (!valid) issues.push({ field, code: 'type' })
      continue
    }
    if (field.type === 'items') {
      const items = Array.isArray(value) ? validateItems(value) : [{ index: 0, part: 'format' as const }]
      if (items.length) issues.push({ field, code: 'type', items })
      continue
    }
    if (typeof value !== 'string'
        || (field.type === 'date' && !isIsoDate(value))
        || (field.type === 'ref' && !/^doc:[^\s:]+$/.test(value))) {
      issues.push({ field, code: 'type' })
    } else if (field.type === 'status' && !field.values?.includes(value)) {
      issues.push({ field, code: 'status' })
    } else if (field.type === 'word'
        && ([...value.trim()].length > 40 || /[.!?。！？]$|(?:습니다|입니다|하세요|한다|했다|해요|돼요|해줘|해주세요)$/.test(value.trim()))) {
      issues.push({ field, code: 'word' })
    }
  }
  return issues
}
