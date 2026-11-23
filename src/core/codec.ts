import { workOrderSchema, type Candidates } from './validator'

export interface WorkOrderCodec {
  extract(input: string, year: number): Candidates
}

export interface OnDeviceWorkOrderCodec {
  extract(input: string, year: number): Promise<Candidates>
}

const statuses = workOrderSchema.fields.find(field => field.type === 'status')?.values ?? []
const requestEnding = /\s*(?:(?:작업(?:지시)?(?:을|를)?\s*)?(?:만들어\s*주(?:세요|십시오)|만들어\s*줘|생성해\s*(?:줘|주세요)|등록해\s*(?:줘|주세요))|해\s*(?:줘|주세요))[.!?。！？]*$/
const creationOnly = /^create\s+(?:a\s+)?work\s+order[.!]?$/i
const labels = /(?:^|[\s,.;，。])(?:(제목|할\s*일|금지|참조문서|메모)\s*[:：]|(담당|기한|상태)(?:(?:은|는)\s*|\s*[:：]\s*|\s+))/g

export const splitList = (value: string) => value.split(/[,，]/).map(item => item.trim()).filter(Boolean)

function cleanClause(value: string) {
  return value.trim().replace(/^\s*[,;，]+|[,;，]+\s*$/g, '').trim()
}

export function normalizeDate(raw: string, year: number): string {
  const iso = raw.match(/^\d{4}-\d{2}-\d{2}(?=$|\s|까지|[.!?。！？])/)
  if (iso) return iso[0]
  const local = raw.match(/^(\d{1,2})월\s*(\d{1,2})일(?=$|\s|까지|[.!?。！？])/)
  if (!local) return raw
  return `${year}-${local[1].padStart(2, '0')}-${local[2].padStart(2, '0')}`
}

export const ruleBasedCodec: WorkOrderCodec = {
  extract(input, year) {
    const candidates: Candidates = {}
    const markers = [...input.matchAll(labels)]
    const statusPattern = new RegExp(`(?:^|[\\s,;，])(${statuses.join('|')})(?=$|[\\s,.;，。])`, 'g')
    let phrase = cleanClause(input.slice(0, markers[0]?.index))
    let implicitStatus = [...phrase.matchAll(statusPattern)][0]?.[1]
    for (const [index, marker] of markers.entries()) {
      const name = (marker[1] ?? marker[2]).replace(/\s/g, '')
      let value = cleanClause(input.slice(marker.index + marker[0].length, markers[index + 1]?.index))
      if (name !== '메모' && name !== '제목') value = cleanClause(value.replace(requestEnding, ''))
      if (name === '담당' || name === '기한') {
        const status = [...value.matchAll(statusPattern)].find(match => match.index > 0)
        if (status) {
          implicitStatus ??= status[1]
          value = cleanClause(value.slice(0, status.index))
        }
      }
      if (name === '담당') candidates[name] = value.split(/[\s,.。]+/)[0]
      else if (name === '기한') candidates[name] = normalizeDate(value, year)
      else if (name === '상태') candidates[name] = value.replace(/(?:으로|로|입니다|이에요)[.!?]?$|[.!?]$/u, '')
      else if (name === '할일' || name === '금지') candidates[name] = splitList(value)
      else candidates[name] = value
    }
    phrase = phrase.replace(statusPattern, ' ')
    const inlineDate = /(?:^|\s)(\d{4}-\d{2}-\d{2}|\d{1,2}월\s*\d{1,2}일)(?:까지)?(?=$|[\s,.;，。])/
    const date = phrase.match(inlineDate)
    if (date) {
      candidates.기한 ??= normalizeDate(date[1], year)
      phrase = phrase.replace(inlineDate, ' ')
    }
    candidates.상태 ??= implicitStatus ?? '대기'
    if (!('제목' in candidates) && !creationOnly.test(phrase)) {
      const title = cleanClause(phrase.replace(requestEnding, '')).split(/[,;，\n]/, 1)[0].trim()
      if (title) candidates.제목 = title
    }
    return candidates
  },
}
