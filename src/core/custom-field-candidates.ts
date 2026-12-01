type ContentKind = 'word' | 'text' | 'number' | 'date' | 'ref' | 'list'

export type FieldCandidate = {
  name: string
  kind: ContentKind
  source: 'definition' | 'document'
  excerpt: string
}

// Require a field label or a value in a recognizable content pattern.
const labeledFields: ReadonlyArray<readonly [string, ContentKind, RegExp]> = [
  ['품목', 'word', /(?:^|[\s,])품목\s*[:：]\s*([^\n.!?]+)/u],
  ['책 제목', 'word', /(?:^|[\s,])책 제목\s*[:：]\s*([^\n.!?]+)/u],
  ['금액', 'number', /(?:^|[\s,])금액\s*[:：]?\s*\d[\d,]*(?:\.\d+)?\s*(?:만\s*원|원|엔|달러)?/u],
  ['날짜', 'date', /(?:^|[\s,])날짜\s*[:：]?\s*(?:\d{4}-\d{2}-\d{2}|오늘|어제|내일)/u],
  ['메모', 'text', /(?:^|[\s,])메모\s*[:：]\s*([^\n]+)/u],
  ['문서 참조', 'ref', /(?:^|[\s,])문서 참조\s*[:：]\s*doc:[\w-]+/u],
  ['항목', 'list', /(?:^|[\s,])항목\s*[:：]\s*[^\n,]+,[^\n,]+/u],
]

export function extractFieldCandidates(definition: string, document: string): FieldCandidate[] {
  const found = new Map<string, FieldCandidate>()
  for (const [source, input] of [['definition', definition], ['document', document]] as const) {
    const add = (name: string, kind: ContentKind, excerpt: string) => {
      if (!found.has(name)) found.set(name, { name, kind, source, excerpt: excerpt.trim() })
    }
    for (const [name, kind, pattern] of labeledFields) {
      const match = input.match(pattern)
      if (match && (match[1] === undefined || match[1].trim())) add(name, kind, match[0])
    }

    const sale = input.match(/(?:^|[\n.!?]\s*)([^\n.!?,\d]{1,40}?)\s+(\d[\d,]*(?:\.\d+)?\s*(?:만\s*)?원)에\s*(?:판매|예약|거래|올려|팔)/u)
    if (sale?.[1].trim()) {
      add('품목', 'word', sale[0].trim().replace(/^[.!?]\s*/u, ''))
      add('금액', 'number', sale[2])
    }

    const book = input.match(/『[^』\n]+』\s*[^.!?\n]{0,40}읽/u)
    if (book) {
      add('책 제목', 'word', book[0])
      const start = input.match(/(?:지난주|이번 주|\d{1,2}월\s*\d{1,2}일|오늘|어제)부터\s*읽기\s*시작/u)
      if (start) add('읽기 시작 시점', 'word', start[0])
    }

    const watering = input.match(/(?:^|[\n.!?]\s*)([^\s.!?,]+)\s+((?:오늘|어제|\d{4}-\d{2}-\d{2})\s+(?:물을\s*줬|물\s*줬))/u)
    if (watering) {
      add('식물', 'word', watering[0].trim().replace(/^[.!?]\s*/u, ''))
      add('물 준 날짜', 'date', watering[2])
    }
  }
  return [...found.values()]
}
