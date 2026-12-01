import { Pin, PinOff, X } from 'lucide-react'
import { useEffect, useId, useState, type RefObject } from 'react'
import { documentTitle, formatYen, translateSearch, type SearchCondition, type SearchQuery } from '../core/document-search'
import { getDocument, searchDocuments, type DocumentRecord } from '../core/store'
import { documentSchemas, type Field } from '../core/validator'
import { Button } from './ui/button'
import { ChoiceButtons } from './work-order'

const copy = {
  en: {
    title: 'Command launcher', close: 'Close launcher', query: 'What are you looking for?', find: 'Search',
    actions: 'Commands', pin: 'Pin', unpin: 'Unpin',
    example: 'For example: overdue invoices', words: 'Words', remove: 'Remove condition',
    field: 'Field', operator: 'Operator', value: 'Value', apply: 'Apply condition', add: 'Add condition',
    any: 'Choose…', type: 'Type', count: 'Documents', total: 'Total', empty: 'No matching documents.',
    error: 'Could not read this cell. Try searching again.', loading: 'Searching…', cancel: 'Cancel', reference: 'Use as source estimate',
  },
  ko: {
    title: '실행창', close: '실행창 닫기', query: '어떤 문서를 찾으세요?', find: '검색',
    actions: '실행', pin: '핀 고정', unpin: '핀 해제',
    example: '예: 기한 지난 청구서', words: '단어', remove: '조건 삭제',
    field: '칸', operator: '연산자', value: '값', apply: '조건 적용', add: '조건 추가',
    any: '선택하세요', type: '타입', count: '건수', total: '합계', empty: '맞는 문서가 없습니다.',
    error: '이 셀을 읽지 못했습니다. 다시 검색해 주세요.', loading: '검색 중…', cancel: '취소', reference: '근거견적으로 사용',
  },
  ja: {
    title: 'コマンドランチャー', close: 'ランチャーを閉じる', query: 'どの文書を探しますか？', find: '検索',
    actions: 'コマンド', pin: 'ピン留め', unpin: 'ピン留めを外す',
    example: '例：期限超過の請求書', words: 'キーワード', remove: '条件を削除',
    field: '項目', operator: '演算子', value: '値', apply: '条件を適用', add: '条件を追加',
    any: '選択してください', type: '型', count: '件数', total: '合計', empty: '一致する文書がありません。',
    error: 'このセルを読み込めませんでした。もう一度検索してください。', loading: '検索中…', cancel: 'キャンセル', reference: '元の見積書として使う',
  },
} as const

type Locale = keyof typeof copy
type Labels = (typeof copy)[Locale]
const textCondition = { field: '', operator: '=' as const, value: '' }

function ConditionEditor({ initial, type, scope, records, labels, onSave, onRemove, onClose }: {
  initial?: SearchCondition
  type?: string
  scope?: Field[]
  records: DocumentRecord[]
  labels: Labels
  onSave: (condition: SearchCondition) => void
  onRemove?: () => void
  onClose: () => void
}) {
  const [condition, setCondition] = useState(initial ?? textCondition)
  const schemas = type && initial?.field !== '타입' ? documentSchemas.filter(schema => schema.type_name === type) : documentSchemas
  const fields = (scope ?? schemas.flatMap(schema => schema.fields)).filter(field => ['date', 'ref', 'status'].includes(field.type))
  const field = fields.find(field => field.name === condition.field)
  const choices = condition.field === '타입' ? documentSchemas.map(schema => schema.type_name)
    : field?.type === 'status' ? [...new Set(fields.filter(item => item.name === condition.field).flatMap(item => item.values ?? []))] : []
  const isReference = field?.type === 'ref'
  const candidates = condition.field === '근거견적' || condition.field === '개정원본'
    ? records.filter(record => record.type === '견적서') : records
  const label = condition.field === '타입' ? labels.type : condition.field
  const setValue = (value: string) => setCondition(current => ({ ...current, value }))
  return <form className="search-editor" onSubmit={event => {
    event.preventDefault()
    if (condition.field && condition.value) onSave(condition)
  }}>
    <label>{labels.field}
      <select value={condition.field} onChange={event => setCondition({ ...textCondition, field: event.target.value })} required>
        <option value="">{labels.any}</option>
        {!scope && <option value="타입">{labels.type}</option>}
        {[...new Set(fields.map(field => field.name))].map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    {condition.field && <>
      <label>{labels.operator}
        <select value={condition.operator} onChange={event => setCondition(current => ({
          ...current, operator: event.target.value as SearchCondition['operator'],
        }))}>
          {(field?.type === 'date' ? ['=', '≠', '<', '≤', '>', '≥'] : ['=', '≠']).map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      {choices.length > 0 ? <fieldset>
        <legend>{label} {condition.value && <strong>· {condition.value}</strong>}</legend>
        <ChoiceButtons choices={choices.map(value => ({ value, label: value }))} onSelect={setValue} />
      </fieldset> : isReference ? <label>{label}
        <select required value={condition.value} onChange={event => setValue(event.target.value)}>
          <option value="">{labels.any}</option>
          {condition.value && !candidates.some(record => `doc:${record.id}` === condition.value)
            && <option value={condition.value}>{condition.value}</option>}
          {candidates.map(record => <option key={record.id} value={`doc:${record.id}`}>
            {documentTitle(record)}{!scope && <> · {record.id}</>}
          </option>)}
        </select>
      </label> : <label>{label}<input required type="date" value={condition.value} onChange={event => setValue(event.target.value)} /></label>}
    </>}
    <div className="search-actions">
      <Button type="submit" disabled={!condition.value}>{labels.apply}</Button>
      {onRemove && <Button type="button" variant="outline" onClick={onRemove}>{labels.remove}</Button>}
      <Button type="button" variant="ghost" onClick={onClose}>{labels.cancel}</Button>
    </div>
  </form>
}

export function SearchConditions({ query, editing, locale, records, scope, onEditing, onChange }: {
  query: SearchQuery; editing?: number; locale: Locale; records: DocumentRecord[];
  scope?: Field[]; onEditing: (value?: number) => void; onChange: (query: SearchQuery) => void
}) {
  const labels = copy[locale]
  const selectedType = query.conditions.find(condition => condition.field === '타입' && condition.operator === '=')?.value
  function change(next?: SearchCondition) {
    if (editing === undefined) return
    const conditions = [...query.conditions]
    if (editing === -1 && next) conditions.push(next)
    else if (editing >= 0) conditions.splice(editing, 1, ...(next ? [next] : []))
    onChange({ ...query, conditions })
    onEditing(undefined)
  }
  return <>
    <div className="search-chips">
      {query.words && <span>{labels.words} · {query.words}</span>}
      {query.conditions.map(({ field, operator, value }, index) => {
        const reference = scope && value.startsWith('doc:') && records.find(record => record.id === value.slice(4))
        return <Button key={index} type="button" variant="outline" aria-expanded={editing === index}
          onClick={() => onEditing(editing === index ? undefined : index)}>
          {field === '타입' ? labels.type : field} {operator} {reference ? documentTitle(reference) : value}
        </Button>
      })}
      {(!scope || scope.some(field => ['date', 'ref', 'status'].includes(field.type))) &&
        <Button type="button" variant="ghost" aria-expanded={editing === -1}
          onClick={() => onEditing(editing === -1 ? undefined : -1)}>{labels.add}</Button>}
    </div>
    {editing !== undefined && <ConditionEditor key={editing} type={selectedType} scope={scope} records={records}
      initial={query.conditions[editing]} labels={labels} onSave={change}
      onRemove={editing < 0 ? undefined : () => change()} onClose={() => onEditing(undefined)} />}
  </>
}

export function DocumentSearch({ dialog, accountId, locale, records, pins, actions, onTogglePin, onOpen, onReference }: {
  dialog: RefObject<HTMLDialogElement | null>
  accountId?: string
  locale: Locale
  records: DocumentRecord[]
  pins: string[]
  actions: { label: string; run: () => void }[]
  onTogglePin: (id: string) => void
  onOpen: (record: DocumentRecord) => void
  onReference?: (record: DocumentRecord) => void
}) {
  const title = useId()
  const labels = copy[locale]
  const [input, setInput] = useState('')
  const [query, setQuery] = useState<SearchQuery>()
  const [editing, setEditing] = useState<number>()
  const [result, setResult] = useState<Awaited<ReturnType<typeof searchDocuments>>>()
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!query) return
    let active = true
    searchDocuments(query, accountId).then(result => {
      if (active) setResult(result)
    }, () => { if (active) setError(true) })
    return () => { active = false }
  }, [query, accountId, records])

  const run = (next: SearchQuery) => {
    setResult(undefined)
    setError(false)
    setQuery(next)
    setEditing(undefined)
  }
  const openResult = async (id: string, select = onOpen) => {
    try {
      const record = await getDocument(id, accountId)
      if (!record) throw new Error('Missing document')
      if (!dialog.current?.open) return
      dialog.current.close()
      select(record)
    } catch {
      setError(true)
    }
  }
  return <dialog id="document-search" ref={dialog} className="document-search" aria-labelledby={title} onClose={() => {
    setInput('')
    setQuery(undefined)
    setEditing(undefined)
    setResult(undefined)
    setError(false)
  }}>
    <header><h1 id={title}>{labels.title}</h1><form method="dialog">
      <Button type="submit" variant="ghost" size="icon" aria-label={labels.close}><X aria-hidden="true" /></Button>
    </form></header>
    <search>
      <form className="search-form" onSubmit={event => {
        event.preventDefault()
        if (input.trim()) run(translateSearch(input))
      }}>
        <label htmlFor={title + '-query'}>{labels.query}</label>
        <div className="search-actions">
          <input id={title + '-query'} name="query" type="search" required
            placeholder={labels.example} value={input} onChange={event => setInput(event.target.value)} />
          <Button type="submit">{labels.find}</Button>
        </div>
      </form>
    </search>
    <div className="launcher-actions" role="group" aria-label={labels.actions}>
      {actions.map(({ label, run: invoke }) => <Button key={label} type="button" variant="outline" onClick={() => {
        dialog.current?.close()
        invoke()
      }}>{label}</Button>)}
    </div>
    {query && <>
      <SearchConditions query={query} editing={editing} locale={locale} records={records}
        onEditing={setEditing} onChange={run} />
      <div role="status" className="search-summary">
        {error ? labels.error : !result ? labels.loading : <>
          <span>{labels.count} · <strong>{result.documents.length}</strong></span>
          {[...result.totals].map(([type, total]) => <span key={type}>{type} {labels.total} · <strong>{formatYen.format(total)}</strong></span>)}
          {result.documents.length === 0 && <p>{labels.empty}</p>}
        </>}
      </div>
      {result && <ul className="search-results">
        {result.documents.map(record => {
          const pinned = pins.includes(record.id)
          const action = pinned ? labels.unpin : labels.pin
          const Icon = pinned ? PinOff : Pin
          return <li key={record.id}>
            <button type="button" onClick={() => void openResult(record.id)}>
              <strong>{record.title}</strong><span>{record.type}</span>
            </button>
            <Button type="button" variant="ghost" size="icon" aria-label={`${action} · ${record.title}`} title={action}
              onClick={() => onTogglePin(record.id)}><Icon aria-hidden="true" /></Button>
            {onReference && record.type === '견적서' &&
              <Button type="button" variant="outline" onClick={() => void openResult(record.id, onReference)}>{labels.reference}</Button>}
          </li>
        })}
      </ul>}
    </>}
  </dialog>
}
