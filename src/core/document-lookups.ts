import { findBuiltinType } from './builtin-types'
import { customDocumentDetails, customDocumentType } from './custom-type'
import { lookupReference, lookupTargetField, type LookupResult, type TargetSchema } from './lookup'
import type { Candidates, Field } from './validator'
import { tradeValues } from './trade-review'

type LookupDocument = { type: string; fields: Candidates; typeVersion?: number; schema?: { fields: readonly Field[]; type_version: number } }
export type LookupValues = Record<string, LookupResult>

export function lookupFields(document: LookupDocument) {
  const custom = document.type === customDocumentType ? customDocumentDetails(document.fields) : undefined
  const schema = document.schema ?? findBuiltinType(document.type, document.typeVersion)
  return {
    values: custom?.values ?? document.fields,
    fields: (custom?.definition.fields ?? schema?.fields ?? []).filter(field => field.type === 'lookup'),
  }
}

export function resolveLookup(field: Field, values: Candidates, get: (id: string) => LookupDocument | undefined,
  getCustomType?: (key: string) => TargetSchema | undefined): LookupResult {
  const ref = lookupReference(field, values)
  if (ref == null || ref === '') return { state: 'empty' }
  if (!field.lookup || typeof ref !== 'string' || !/^doc:[^\s:]+$/.test(ref)) return { state: 'missing' }
  const { target_type: type, target_field: name } = field.lookup
  const target = get(ref.slice(4))
  if (!target) return { state: 'missing' }
  const custom = target.type === customDocumentType ? customDocumentDetails(target.fields) : undefined
  if ((custom?.definition.key ?? target.type) !== type) return { state: 'missing' }
  const schema = custom?.definition ?? target.schema ?? findBuiltinType(target.type, target.typeVersion)
  const kind = lookupTargetField(type, name, schema)
  const current = custom && getCustomType?.(type)
  if (!kind || (current && !lookupTargetField(type, name, current))) return { state: 'missing' }
  const fields = custom?.values ?? target.fields
  const value = kind === 'total' ? tradeValues(type, fields).합계 : Object.hasOwn(fields, name) ? fields[name] : undefined
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return { state: 'empty' }
  return { state: 'value', value, ...(kind === 'total' ? { format: 'yen' as const } : {}) }
}
