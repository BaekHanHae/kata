import { usableTrade, tradeValues } from './trade-review'
import type { DocumentRecord } from './store'
import { addYen, formatYen, itemSubtotal, type YenAmount } from './yen'
import { customDocumentDetails, customDocumentType } from './custom-type'
import { documentSchemas, estimateSchema, invoiceSchema, isIsoDate, isItemQuantity, projectSchema, workOrderSchema, type Candidates, type EstimateItem } from './validator'

export type SearchCondition = {
  field: string
  operator: '=' | '≠' | '<' | '≤' | '>' | '≥'
  value: string
}
export type SearchQuery = { words: string; conditions: SearchCondition[] }
export type SearchResult = { id: string; type: string; title: string; updatedAt: string }
export type SearchEntry = SearchResult & {
  indexValues: Record<string, string>
  plainText: string
  amount?: string
  referenceLabel?: string
}

export { formatYen } from './yen'

export function documentAmounts(items: EstimateItem[]) {
  const lines = items.map(item => ({ ...item, subtotal: itemSubtotal(item.단가, item.수량) }))
  return { lines, total: lines.reduce<YenAmount>((sum, line) => addYen(sum, line.subtotal), 0n) }
}

export function documentTitle({ type, fields }: DocumentRecord) {
  const custom = type === customDocumentType ? customDocumentDetails(fields) : undefined
  if (!custom) return String(fields.이름 ?? fields.건명 ?? fields.제목 ?? '')
  const firstWord = custom.definition.fields.find(field => field.type === 'word' && custom.values[field.name])
  return firstWord ? String(custom.values[firstWord.name]) : custom.definition.name
}
export const isMoneyType = (type: string) => type === estimateSchema.type_name || type === invoiceSchema.type_name
export const normalizeSearch = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function workOrderLetter(fields: Candidates) {
  return `${fields.담당} 담당자님

아래 작업의 진행 상황을 공유합니다.

- 제목: ${fields.제목}
- 기한: ${fields.기한}
- 상태: ${fields.상태}

확인 부탁드립니다.`
}

export function tradeLetter(title: string, fields: Candidates, isInvoice: boolean, referenceLabel = '') {
  return {
    salutation: `${fields.거래처} 님`,
    introduction: `${title}에 대한 ${isInvoice ? '청구' : '견적'}입니다.`,
    details: isInvoice
      ? `청구일: ${fields.청구일}\n입금기한: ${fields.입금기한}\n근거 견적: ${referenceLabel}\n담당: ${fields.담당}`
      : `유효기한: ${fields.유효기한}\n담당: ${fields.담당}`,
  }
}

export function projectSummary(fields: Candidates) {
  return `타겟: ${(fields.타겟 as string[]).join(', ')}
현재 단계: ${fields.현재단계} · 공개 범위: ${fields.공개범위}
갱신일: ${fields.갱신일}`
}

export function toSearchEntry(record: DocumentRecord): SearchEntry {
  const { id, type, fields, updatedAt } = record
  const custom = type === customDocumentType ? customDocumentDetails(fields) : undefined
  if (custom) {
    const title = documentTitle(record)
    const indexValues: Record<string, string> = { 타입: custom.definition.name }
    const text = [title, custom.definition.name]
    for (const field of custom.definition.fields) {
      const value = custom.values[field.name]
      if (typeof value === 'string' || typeof value === 'number') text.push(String(value))
      if (Array.isArray(value)) text.push(value.join(' '))
      if (typeof value === 'string' && ['date', 'status', 'ref'].includes(field.type)) indexValues[field.name] = value
    }
    return { id, type: custom.definition.name, title, updatedAt, plainText: normalizeSearch(text.join(' ')), indexValues }
  }
  const schema = documentSchemas.find(item => item.type_name === type)
  const indexValues: Record<string, string> = { 타입: type }
  const title = documentTitle(record)
  const text = [title]
  if (type === workOrderSchema.type_name) text.push(workOrderLetter(fields))
  if (type === projectSchema.type_name && Array.isArray(fields.타겟)) text.push(projectSummary(fields))
  if (isMoneyType(type)) text.push(...Object.values(tradeLetter(title, fields, type === invoiceSchema.type_name)))
  let amount: string | undefined
  // Use the same field values and formatted item amounts as the document views.
  for (const field of schema?.fields ?? []) {
    const value = fields[field.name]
    if (value == null) continue
    if (typeof value === 'string') {
      if (field.type === 'date' || field.type === 'status' || field.type === 'ref') indexValues[field.name] = value
      if (type !== invoiceSchema.type_name || field.name !== '근거견적') text.push(value)
    } else if (field.type === 'items' && Array.isArray(value)
      && value.every(item => item && Number.isSafeInteger(item.단가) && isItemQuantity(item.수량))) {
      const { lines, total } = documentAmounts(value as EstimateItem[])
      for (const line of lines) text.push(`${line.품목}: ${formatYen.format(line.단가)} × ${line.수량} = ${formatYen.format(line.subtotal)}`)
      text.push(`합계: ${formatYen.format(total)}`)
      const financial = tradeValues(type, fields)
      if (usableTrade(type, fields, record.review) && typeof financial.합계 === 'string') {
        text.push(`소계: ${formatYen.format(total)} 소비세: ${formatYen.format(Number(financial.소비세))} 합계: ${formatYen.format(financial.합계)}`)
        amount = financial.합계
      }
    } else if (Array.isArray(value)) {
      text.push(value.join(' '))
    }
  }
  const referenceLabel = type === estimateSchema.type_name ? `${title} · ${fields.거래처}` : undefined
  return { id, type, title, updatedAt, plainText: normalizeSearch(text.join(' ')), indexValues, amount, referenceLabel }
}

const typeAliases: [string, RegExp][] = [
  ['청구서', /청구서|(?:^|\s)청구(?=\s|$)|\binvoices?\b|請求書/iu],
  ['견적서', /견적서|(?:^|\s)견적(?=\s|$)|\bestimates?\b|見積書/iu],
  ['작업지시', /작업\s*지시(?:서)?|\bwork orders?\b|作業指示/iu],
  ['프로젝트 개요', /프로젝트\s*개요|\bproject overview\b|プロジェクト概要/iu],
]

const overduePattern = /(?:입금|유효)?기한\s*(?:이\s*)?(?:지난|경과|초과)|연체|\boverdue\b|期限超過|期限切れ/iu
const monthPattern = /이번\s*달|이달|\bthis month\b|今月/iu

export function translateSearch(input: string, now = new Date()): SearchQuery {
  let words = input.normalize('NFKC')
  const quoted = words.trim().match(/^["“](.+)["”]$/u)
  if (quoted) return { words: normalizeSearch(quoted[1]), conditions: [] }
  const conditions: SearchCondition[] = []
  const type = typeAliases.find(([, pattern]) => pattern.test(words))
  const schema = documentSchemas.find(item => item.type_name === type?.[0])
  const add = (field: string, operator: SearchCondition['operator'], value: string) => conditions.push({ field, operator, value })
  if (type) {
    add('타입', '=', type[0])
    words = words.replace(type[1], ' ')
  }

  const withOverdue = overduePattern.test(words) && !!schema
  const dateFields = schema?.fields.filter(field => field.type === 'date') ?? []
  const dateField = dateFields.find(field => words.includes(field.name))?.name
    ?? (schema === invoiceSchema ? (withOverdue ? '입금기한' : '청구일') : dateFields[0]?.name)
  if (withOverdue && dateField) {
    add(dateField, '<', localDate(now))
    if (schema === invoiceSchema) add('상태', '≠', '입금완료')
    if (schema === estimateSchema) add('상태', '≠', '승인')
    words = words.replace(overduePattern, ' ').replace(dateField, ' ')
  }
  if (schema === invoiceSchema && /미납|\bunpaid\b|未払い/iu.test(words)) {
    if (!withOverdue) add('상태', '≠', '입금완료')
    words = words.replace(/미납|\bunpaid\b|未払い/iu, ' ')
  }
  if (dateField && monthPattern.test(words)) {
    add(dateField, '≥', localDate(new Date(now.getFullYear(), now.getMonth(), 1)))
    add(dateField, '<', localDate(new Date(now.getFullYear(), now.getMonth() + 1, 1)))
    words = words.replace(monthPattern, ' ').replace(dateField, ' ')
  }
  const dates = [...words.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map(match => match[0]).filter(isIsoDate)
  if (dateField && dates.length) {
    add(dateField, dates.length > 1 ? '≥' : '=', dates[0])
    if (dates.length > 1) add(dateField, '≤', dates[1])
    for (const date of dates.slice(0, 2)) words = words.replace(date, ' ')
    words = words.replace(dateField, ' ').replace(/(?:부터|까지|~|\bto\b|から|まで)/giu, ' ')
  }

  const ref = words.match(/doc:[\w-]+/u)?.[0]
  const refField = schema?.fields.find(field => field.type === 'ref' && words.includes(field.name))
    ?? schema?.fields.find(field => field.type === 'ref')
  if (ref && refField) {
    add(refField.name, '=', ref)
    words = words.replace(ref, ' ').replace(refField.name, ' ')
  }

  for (const field of schema?.fields.filter(field => field.type === 'status') ?? []) {
    for (const value of field.values ?? []) {
      const spacedValue = [...value].join('\\s*')
      const status = new RegExp(`(?:(?:상태\\s*[:=]?\\s*)?)(제외\\s*)?(${spacedValue})(?:\\s*(아닌|빼고|제외))?`, 'u')
      const match = words.match(status)
      if (!match) continue
      const operator = match[1] || match[3] ? '≠' : '='
      if (!conditions.some(condition => condition.field === field.name && condition.operator === operator && condition.value === value)) {
        add(field.name, operator, value)
      }
      words = words.replace(match[0], ' ')
      break
    }
  }
  if (conditions.length) words = words.replace(/^\s*の\s*/u, ' ').replace(/(?:^|\s)(?:검색|찾기|찾아줘|합계|건수|\bfind\b|\bshow\b|\btotal\b|検索|合計)(?=\s|$)/giu, ' ')
  return { words: normalizeSearch(words), conditions }
}

function matches(entry: SearchEntry, { field, operator, value }: SearchCondition) {
  const actual = entry.indexValues[field]
  if (actual === undefined) return false
  switch (operator) {
    case '=': return actual === value
    case '≠': return actual !== value
    case '<': return actual < value
    case '≤': return actual <= value
    case '>': return actual > value
    case '≥': return actual >= value
  }
}

export function searchEntries(entries: SearchEntry[], { words, conditions }: SearchQuery) {
  const byId = new Map(entries.map(entry => [entry.id, entry]))
  const previous = entries.flatMap(entry => {
    const ref = entry.indexValues.개정원본?.slice('doc:'.length)
    return ref && ref !== entry.id && byId.get(ref)?.type === entry.type ? [ref] : []
  })
  const superseded = new Set(previous)
  const terms = normalizeSearch(words).split(' ').filter(Boolean)
  const found = entries.filter(entry => {
    if (superseded.has(entry.id) || !conditions.every(condition => matches(entry, condition))) return false
    const estimate = byId.get(entry.indexValues.근거견적?.slice('doc:'.length) ?? '')
    const plainText = estimate?.referenceLabel ? `${entry.plainText} ${normalizeSearch(estimate.referenceLabel)}` : entry.plainText
    return terms.every(term => plainText.includes(term))
  })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
  const totals = new Map<string, YenAmount>()
  for (const entry of found) {
    if (entry.amount !== undefined) totals.set(entry.type, addYen(totals.get(entry.type) ?? 0n, entry.amount))
  }
  for (const { field, value } of conditions) {
    if (field === '타입' && isMoneyType(value) && !totals.has(value)) totals.set(value, 0n)
  }
  return {
    documents: found.map(({ id, type, title, updatedAt }) => ({ id, type, title, updatedAt })),
    totals,
  }
}
