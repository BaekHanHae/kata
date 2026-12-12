import { findBuiltinType } from './builtin-types'
import type { Candidates, Field } from './validator'

export type TargetSchema = { fields: readonly Field[]; type_version?: number }
type TargetResolver = (type: string) => TargetSchema | undefined
export type LookupResult =
  | { state: 'missing' | 'empty' }
  | { state: 'value'; value: unknown; format?: 'yen' }

export function lookupTargetField(type: string, name: string, schema?: TargetSchema) {
  if (!schema) return
  if (schema.fields.some(field => field.name === name && field.type !== 'lookup')) return 'field'
  // Reviewed trade documents already expose the computed total in their detail.
  if ((type === '견적서' || type === '청구서') && (schema.type_version ?? 0) >= 2 && name === '합계'
    && schema.fields.some(field => field.name === '항목' && field.type === 'items')
    && schema.fields.some(field => field.name === '소비세' && field.type === 'number')) return 'total'
}

export function lookupDefinitionError(fields: readonly Field[], resolve: TargetResolver = findBuiltinType, allowUnresolvedCustom = false) {
  for (const field of fields) {
    if (field.type !== 'lookup') continue
    const rule = field.lookup
    if (field.glass !== undefined && typeof field.glass !== 'boolean') {
      return `“${field.name}” 룩업의 목록 표시(glass)는 true 또는 false여야 합니다.`
    }
    if (field.required !== false) {
      return `“${field.name}” 룩업 칸은 읽기 전용이며 필수 입력으로 지정할 수 없습니다.`
    }
    const source = fields.find(item => item.name === rule?.ref_field)
    if (!source) return `“${field.name}” 룩업의 참조 칸 “${rule?.ref_field ?? ''}”이(가) 없습니다.`
    if (source.type !== 'ref') return `“${source.name}”은(는) 참조(ref) 칸이어야 합니다.`
    const target = rule && typeof rule.target_type === 'string' ? resolve(rule.target_type) : undefined
    if (allowUnresolvedCustom && !target && rule && typeof rule.target_type === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(rule.target_type)
      && typeof rule.target_field === 'string' && rule.target_field.trim()) continue
    if (!target) return `“${field.name}” 룩업의 대상 타입 “${rule?.target_type ?? ''}”을(를) 찾을 수 없습니다.`
    if (!rule || !lookupTargetField(rule.target_type, rule.target_field, target)) {
      return `“${rule?.target_type}” 타입에 가져올 칸 “${rule?.target_field ?? ''}”이(가) 없습니다.`
    }
  }
}

export function lookupReference(field: Field, values: Candidates) {
  return field.lookup && Object.hasOwn(values, field.lookup.ref_field) ? values[field.lookup.ref_field] : undefined
}
