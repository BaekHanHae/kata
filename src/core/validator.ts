import workOrder from '../../schema-work-order.json'
import project from '../../schema-project.json'

type FieldType = 'word' | 'person' | 'date' | 'status' | 'list' | 'ref' | 'text'
type Field = {
  name: string
  type: FieldType
  required: boolean
  values?: readonly string[]
}

export const workOrderSchema = { ...workOrder, fields: workOrder.fields as Field[] }
export const projectSchema = { ...project, fields: project.fields as Field[] }
export type Candidates = Record<string, unknown>
export type FieldIssue = {
  field: Field
  code: 'required' | 'type' | 'status' | 'word'
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function validate(fields: readonly Field[], candidates: Candidates): FieldIssue[] {
  const issues: FieldIssue[] = []
  for (const field of fields) {
    const value = candidates[field.name]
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
