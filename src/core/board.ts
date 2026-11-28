import { documentTitle, normalizeSearch } from './document-search'
import { editableFields, editableValues, valuesForRevision } from './revision'
import type { DocumentRecord } from './store'
import { isIsoDate, validate, type Field } from './validator'

export function inspectBoardChange(record: DocumentRecord, field: Field, value: string) {
  const fields = editableFields(record.type, record.fields)
  const choice = fields.find(item => item.name === field.name && item.type === 'status')
  const values = editableValues(record.type, record.fields)
  if (!choice || !choice.values?.includes(value)) return { kind: 'invalid' } as const
  if (values[field.name] === value) return { kind: 'unchanged' } as const
  const next = { ...values, [field.name]: value }
  const issues = validate(fields, next)
  if (issues.length) return { kind: 'blocked', issues } as const
  return { kind: 'ready', snapshot: valuesForRevision(record, next) } as const
}

export function daysUntil(value: unknown, today: string) {
  if (typeof value !== 'string' || !isIsoDate(value)) return undefined
  return (Date.parse(value) - Date.parse(today)) / 86_400_000
}

export function parseBoardCommand(input: string, choices: readonly string[]) {
  const command = normalizeSearch(input).replace(/[.!?。！？]+$/, '')
    .replace(/\s+(?:바꿔\s*(?:줘|주세요)|옮겨\s*(?:줘|주세요)|변경해\s*(?:줘|주세요))$/u, '')
  const compact = command.replace(/\s+/g, '')
  const candidates = [...choices].sort((a, b) => b.length - a.length)
  for (const value of candidates) {
    const token = normalizeSearch(value).replace(/\s+/g, '')
    for (const suffix of ['으로', '로', '']) {
      if (!compact.endsWith(token + suffix)) continue
      const target = compact.slice(0, -token.length - suffix.length).replace(/(?:카드를?|문서를?)$/u, '')
      return { value, target }
    }
  }
}

export function matchesBoardTarget(record: DocumentRecord, target: string) {
  return normalizeSearch(documentTitle(record)).replace(/\s+/g, '').includes(target)
}
