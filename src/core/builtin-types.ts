import invoiceLookups from '../../templates/invoice-lookups.json'
import definitions from './builtin-types.json'
import workOrder from '../../schema-work-order.json'
import project from '../../schema-project.json'
import estimateV1 from '../../schema-estimate.json'
import invoiceV1 from '../../schema-invoice.json'
import type { Field } from './validator'

type BuiltinType = {
  type_name: string
  type_version: number
  fields: Field[]
  page_budget_lines: number
}

const [estimateV2, invoiceV2, customDefinition, customDocument, revision] = definitions
export const builtinTypes = [
  workOrder, estimateV2, invoiceV2, project, customDefinition, customDocument, revision, estimateV1, invoiceV1,
] as readonly BuiltinType[]
// Version 3 is provisioned only for newly created cells. Existing codec contracts
// and the historical migration catalog still resolve the original versions.
export const lookupInvoiceSchema: BuiltinType = {
  ...invoiceV2,
  type_version: 3,
  fields: [...invoiceV2.fields, ...invoiceLookups] as Field[],
}
export const supportedBuiltinTypes = [...builtinTypes, lookupInvoiceSchema]

export const currentBuiltinTypes = builtinTypes.filter(schema => !builtinTypes.some(other =>
  other.type_name === schema.type_name && other.type_version > schema.type_version))

export function findBuiltinType(name: string, version?: number) {
  const types = version === undefined ? currentBuiltinTypes : supportedBuiltinTypes
  return types.find(schema => schema.type_name === name && (version === undefined || schema.type_version === version))
}

export function requireBuiltinType(name: string, version: number) {
  const schema = findBuiltinType(name, version)
  if (!schema) throw new Error(`Missing built-in type: ${name}@${version}`)
  return schema
}
