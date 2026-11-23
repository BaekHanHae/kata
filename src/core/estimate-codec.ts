import { normalizeDate, splitList } from './codec'
import { estimateSchema, type Candidates, type EstimateItem } from './validator'

const numberToken = '[+-]?\\d+(?:\\.\\d+)?'
const priceAtEnd = new RegExp('(?<![\\d.+-])(' + numberToken + ')\\s*원\\s*$')
const quantityAtEnd = new RegExp('(?:[x×]\\s*(' + numberToken + ')|(' + numberToken + ')\\s*개)\\s*$', 'i')
const statuses = estimateSchema.fields.find(field => field.type === 'status')?.values ?? []
const statusWord = new RegExp('(?:^|\\s)(' + statuses.join('|') + ')(?=$|[\\s,.!?])', 'g')
const markers = /(?:^|[\s,;，.])(?:(항목|건명|개정원본|메모)\s*[:：]|(거래처|담당|유효기한|상태)(?:은\s*|는\s*|\s*[:：]\s*|\s+))/g
const requestEnding = /\s*(?:을|를)?\s*(?:만들어\s*(?:줘|주세요|주십시오)|(?:작성|생성|등록)해\s*(?:줘|주세요))[.!?。！？]*$/u
const inlineDate = /(?:^|\s)(\d{4}-\d{2}-\d{2}|\d{1,2}월\s*\d{1,2}일)(?:까지)?(?=$|[\s,.;，。])/

export function parseEstimateItems(input: string): (EstimateItem | string)[] {
  return splitList(input).map(raw => {
    let line = raw
    let quantity: string | undefined
    const trailingQuantity = line.match(quantityAtEnd)
    if (trailingQuantity) {
      quantity = trailingQuantity[1] ?? trailingQuantity[2]
      line = line.slice(0, trailingQuantity.index).trim()
    }
    const price = line.match(priceAtEnd)
    if (!price) return raw
    let name = line.slice(0, price.index).trim()
    const leadingQuantity = name.match(quantityAtEnd)
    if (leadingQuantity) {
      if (quantity !== undefined) return raw
      quantity = leadingQuantity[1] ?? leadingQuantity[2]
      name = name.slice(0, leadingQuantity.index).trim()
    }
    return { 품목: name, 단가: Number(price[1]), 수량: Number(quantity ?? 1) }
  })
}

export function extractEstimate(input: string, year: number): Candidates {
  const fields: Candidates = {}
  const clauses = [...input.matchAll(markers)]
  let title = input.slice(0, clauses[0]?.index).trim()
  let implicitStatus: string | undefined
  const stripStatus = (value: string) => value.replace(statusWord, (_, status: string) => {
    implicitStatus ??= status
    return ' '
  }).trim()
  for (const [index, clause] of clauses.entries()) {
    const name = clause[1] ?? clause[2]
    let value = input.slice(clause.index + clause[0].length, clauses[index + 1]?.index)
      .trim().replace(/[,;，]+\s*$/, '').trim()
    if (name === '거래처' || name === '담당' || name === '유효기한') value = stripStatus(value)
    if (name === '항목') {
      const trailingStatus = value.match(/(?:[\s,]+)(작성중|제출됨|승인|거절)[.!?。！？]*$/)
      if (trailingStatus) {
        implicitStatus ??= trailingStatus[1]
        value = value.slice(0, trailingStatus.index)
      }
      fields[name] = parseEstimateItems(value)
    }
    else if (name === '유효기한') fields[name] = normalizeDate(value, year)
    else if (name === '담당') fields[name] = value.split(/[\s,.。]+/)[0]
    else if (name === '상태') fields[name] = value.replace(/(?:으로|로|입니다|이에요)?[.!?。！？]*$/, '')
    else fields[name] = value
  }
  title = stripStatus(title)
  const date = title.match(inlineDate)
  if (date) {
    fields.유효기한 ??= normalizeDate(date[1], year)
    title = title.replace(inlineDate, ' ')
  }
  fields.건명 ??= title.replace(requestEnding, '').split(/[,;，\n]/, 1)[0].trim()
  fields.상태 ??= implicitStatus ?? '작성중'
  return fields
}
