import { normalizeDate } from './codec'
import { parseEstimateItems } from './estimate-codec'
import { invoiceSchema, type Candidates } from './validator'

const markers = /(?:^|[\s,;，.。])(?:(건명|항목|메모)\s*[:：]|(거래처|담당|청구일|입금기한|상태|근거\s*견적)(?:은\s*|는\s*|\s*[:：]\s*|\s+))/g
const requestEnding = /\s*(?:을|를)?\s*(?:만들어\s*(?:줘|주세요|주십시오)|(?:작성|생성|발행)해\s*(?:줘|주세요))[.!?。！？]*$/u
const statuses = invoiceSchema.fields.find(field => field.type === 'status')?.values ?? []
const statusSuffix = new RegExp('(?:^|[\\s,])(' + statuses.join('|') + ')[.!?。！？]*$')

export function extractInvoice(input: string, year: number): { fields: Candidates; estimateHint?: string } {
  const fields: Candidates = {}
  const clauses = [...input.matchAll(markers)]
  let title = input.slice(0, clauses[0]?.index).trim().replace(requestEnding, '')
  let implicitStatus: string | undefined
  let estimateHint: string | undefined
  const stripStatus = (value: string) => {
    const match = value.match(statusSuffix)
    if (!match) return value
    implicitStatus ??= match[1]
    return value.slice(0, match.index).trim().replace(/[,，]+$/, '').trim()
  }

  for (const [index, clause] of clauses.entries()) {
    const name = (clause[1] ?? clause[2]).replace(/\s/g, '')
    const raw = input.slice(clause.index + clause[0].length, clauses[index + 1]?.index)
      .trim().replace(/[,;，]+$/, '').trim()
    const value = name === '상태' || name === '메모' || name === '건명'
      ? raw : stripStatus(raw.replace(requestEnding, ''))
    if (name === '항목') fields[name] = parseEstimateItems(value)
    else if (name === '근거견적') estimateHint = value.replace(/[.!?。！？]+$/, '').trim()
    else if (name === '청구일' || name === '입금기한') fields[name] = normalizeDate(value, year)
    else if (name === '담당') fields[name] = value.split(/[\s,.。]+/)[0]
    else if (name === '상태') fields[name] = value.replace(/(?:으로|로|입니다|이에요)?[.!?。！？]*$/, '')
    else fields[name] = value
  }
  title = stripStatus(title)
  fields.건명 ??= title.split(/[,;，\n]/, 1)[0].trim()
  fields.상태 ??= implicitStatus ?? '작성중'
  return { fields, estimateHint }
}
