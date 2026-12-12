import { lookupDefinitionError, type TargetSchema } from './lookup'
import { currentBuiltinTypes, findBuiltinType } from './builtin-types'
import type { DocumentRecord } from './store'
import { validate, type Candidates, type Field } from './validator'

export const customDefinitionType = '사용자 정의 타입'
export const customDocumentType = '사용자 정의 문서'
export const customFieldKinds = ['word', 'text', 'number', 'date', 'status', 'ref', 'list'] as const
export type CustomField = Field & { type: typeof customFieldKinds[number] | 'lookup' }
export type CustomDefinition = { key: string; revision: number; name: string; fields: CustomField[] }

export const objectValue = (value: unknown): Candidates | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Candidates : undefined

export const normalizedName = (name: string) => name.trim().normalize('NFKC').toLowerCase()
const reserved = new Set([...currentBuiltinTypes.filter(schema => schema.type_name !== '문서 개정').map(schema => schema.type_name), '결재'].map(normalizedName))
const validName = (name: unknown): name is string => typeof name === 'string' && name === name.trim()
  && name.length > 0 && [...name].length <= 40 && !/[\r\n]/u.test(name)

export function definitionError(value: unknown, resolveCustom?: (key: string) => TargetSchema | undefined,
  allowUnresolvedCustom = false): string | undefined {
  const d = objectValue(value)
  if (!d || typeof d.key !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(d.key)
    || !Number.isSafeInteger(d.revision) || Number(d.revision) < 1
    || !validName(d.name) || reserved.has(normalizedName(d.name))) return 'name'
  if (!Array.isArray(d.fields) || !d.fields.length) return 'field'
  const seen = new Set<string>()
  for (const input of d.fields) {
    const field = objectValue(input)
    if (!field || !validName(field.name) || typeof field.required !== 'boolean'
      || (field.type !== 'lookup' && !customFieldKinds.some(kind => kind === field.type)) || seen.has(normalizedName(field.name))) return 'field'
    seen.add(normalizedName(field.name))
    if (field.type === 'status' && (!Array.isArray(field.values) || !field.values.length
      || !field.values.every(validName) || new Set(field.values.map(normalizedName)).size !== field.values.length)) return 'choices'
  }
  const fields = d.fields as Field[]
  return lookupDefinitionError(fields, type => type === d.key ? { fields } : findBuiltinType(type) ?? resolveCustom?.(type),
    allowUnresolvedCustom)
}

export function readDefinition(value: unknown): CustomDefinition | undefined {
  return definitionError(value, undefined, true) ? undefined : value as CustomDefinition
}

export function latestDefinitions(records: DocumentRecord[]) {
  const latest = new Map<string, { definition: CustomDefinition; record: DocumentRecord }>()
  const definitions = records.filter(record => record.type === customDefinitionType)
    .sort((a,b) => a.id.localeCompare(b.id))
  for (const record of definitions) {
    const definition = readDefinition(record.fields.정의)
    if (!definition) continue
    const existing = latest.get(definition.key)
    if (!existing || existing.definition.revision <= definition.revision) latest.set(definition.key, { definition, record })
  }
  return [...latest.values()].sort((a,b) => a.definition.name.localeCompare(b.definition.name))
}

export function customRecordIssues(type: string, fields: Candidates) {
  if (type !== customDefinitionType && type !== customDocumentType) return []
  const definition = readDefinition(fields.정의)
  if (!definition) return ['정의']
  if (type === customDefinitionType) return []
  const values = objectValue(fields.값)
  if (!values) return ['값']
  return [...Object.keys(values).filter(key => !definition.fields.some(field => field.name === key)),
    ...validate(definition.fields, values).map(issue => issue.field.name)]
}

export function customDocumentDetails(fields: Candidates) {
  const definition = readDefinition(fields.정의)
  const values = objectValue(fields.값)
  return definition && values ? { definition, values } : undefined
}
