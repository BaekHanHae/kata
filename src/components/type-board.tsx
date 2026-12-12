import { lookupFields, type LookupValues } from '../core/document-lookups'
import { LookupValue } from './document-lookups'
import { usableTrade } from '../core/trade-review'
import { ArrowLeft, ArrowUp, Mic } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { daysUntil, inspectBoardChange, matchesBoardTarget, parseBoardCommand } from '../core/board'
import { documentTitle, localDate, searchEntries, toSearchEntry, type SearchQuery } from '../core/document-search'
import { editableValues } from '../core/revision'
import { saveRevision, type DocumentRecord } from '../core/store'
import { localSeedId } from '../core/sync-documents'
import type { Field } from '../core/validator'
import { SearchConditions } from './document-search'
import { workOrderLabels } from './work-order'
import { useBoardVoice } from './board-voice'
import { Button } from './ui/button'

export const boardLabels = {
  en: {
    browse: 'Browse by type', type: 'Document type', list: 'List', board: 'Board', map: 'Map', group: 'Group by',
    none: 'This type has no choice field to group by.', empty: 'No cards', ungrouped: 'Outside the current choices',
    columns: 'Board columns', close: 'Back to workspace', open: 'Open document', switch: 'View',
    command: 'Adjust with voice or text…', send: 'Review change', mic: 'Speak a board command',
    listening: 'Listening…', voiceUnavailable: 'On-device voice recognition is unavailable. You can type the command.',
    confirm: 'Confirm change', approve: 'Save revision', cancel: 'Cancel', choose: 'Which card should change?',
    noMatch: 'Choose a visible card.', unknown: 'Name the card and one of the board’s column values.',
    pass: 'Validation passed', failure: 'Could not save the change. Reopen the document and try again.',
    invalid: 'The new value is outside this document’s choices.', unchanged: 'The card already has this value.',
  },
  ko: {
    browse: '타입별 문서', type: '문서 타입', list: '목록', board: '보드', map: '지도', group: '그룹 칸',
    none: '묶을 선택지 칸이 없습니다.', empty: '카드 없음', ungrouped: '현재 선택지 밖의 문서',
    columns: '보드 열', close: '작업 공간으로 돌아가기', open: '문서 열기', switch: '보기',
    command: '음성 또는 입력으로 조정…', send: '변경 확인 열기', mic: '보드 음성 명령',
    listening: '듣는 중…', voiceUnavailable: '기기 내 음성 인식을 사용할 수 없습니다. 명령을 입력할 수 있습니다.',
    confirm: '변경 확인', approve: '개정으로 저장', cancel: '취소', choose: '어느 카드를 바꿀까요?',
    noMatch: '보이는 카드 중에서 골라 주세요.', unknown: '카드 이름과 보드 열의 값을 알려 주세요.',
    pass: '검사 통과', failure: '저장하지 못했습니다. 최신 문서를 다시 열어 확인해 주세요.',
    invalid: '이 문서에서 사용할 수 없는 선택지입니다.', unchanged: '카드에 이미 같은 값이 있습니다.',
  },
  ja: {
    browse: '型別の文書', type: '文書の型', list: '一覧', board: 'ボード', map: 'マップ', group: '分類項目',
    none: '分類に使える選択肢がありません。', empty: 'カードなし', ungrouped: '現在の選択肢にない文書',
    columns: 'ボードの列', close: '作業画面へ戻る', open: '文書を開く', switch: '表示',
    command: '音声または入力で変更…', send: '変更を確認', mic: '音声で操作する',
    listening: '聞き取り中…', voiceUnavailable: '端末の音声認識が使えません。文字で入力できます。',
    confirm: '変更を確認', approve: '改訂を保存', cancel: 'キャンセル', choose: '変更するカードを選んでください。',
    noMatch: '表示中のカードを選んでください。', unknown: 'カード名とボードの列の値を入力してください。',
    pass: '検証済み', failure: '保存できませんでした。最新の文書を開き直してください。',
    invalid: 'この文書で使用できない選択肢です。', unchanged: '既に同じ値が設定されています。',
  },
} as const

type Locale = keyof typeof boardLabels
export type BoardType = { key: string; name: string; fields: Field[] }
const emptyQuery: SearchQuery = { words: '', conditions: [] }
const finePointer = '(min-width: 900px) and (pointer: fine)'
const dragFormat = 'application/x-kata-board-card'
type Proposal = { value: string; candidates: DocumentRecord[]; selected?: DocumentRecord; unmatched: boolean }

export function TypeBoard({ active, locale, type, types, records, allRecords, accountId, board, onBoard, onMap, onType, onClose, onOpen, onSaved, lookupsFor }: {
  active: boolean; locale: Locale; type: BoardType; types: BoardType[]; records: DocumentRecord[]; allRecords: DocumentRecord[]; board: boolean;
  accountId?: string; onType: (key: string) => void; onClose: () => void; onOpen: (record: DocumentRecord) => void;
  lookupsFor?: (record: DocumentRecord) => LookupValues;
  onSaved: (record: DocumentRecord) => void; onBoard: (value: boolean) => void; onMap: () => void;
}) {
  const t = boardLabels[locale]
  const question = workOrderLabels[locale]
  const id = useId()
  const [requestedGroup, setGroup] = useState('')
  const [query, setQuery] = useState(emptyQuery)
  const [editing, setEditing] = useState<number>()
  const [column, setColumn] = useState<string>()
  const [expanded, setExpanded] = useState<string>()
  const [command, setCommand] = useState('')
  const [proposal, setProposal] = useState<Proposal>()
  const [commandError, setCommandError] = useState('')
  const [cardError, setCardError] = useState<{ id: string; message: string }>()
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const scroll = useRef(new Map<string, number>())
  const boardBody = useRef<HTMLDivElement>(null)
  const chipRow = useRef<HTMLDivElement>(null)
  const groups = type.fields.filter(field => field.type === 'status' && field.values?.length)
  const group = groups.find(field => field.name === requestedGroup)
    ?? groups.find(field => field.name === '상태') ?? groups[0]
  const showingBoard = board && !!group
  const choices = group?.values ?? []
  const lookup = new Map(records.map(record => [record.id, record]))
  const searching = !!query.words.trim() || query.conditions.length > 0
  const usableRecords = records.filter(record => usableTrade(record.type, record.fields, record.review))
  const filtered = searching
    ? searchEntries(usableRecords.map(toSearchEntry), query).documents.map(record => lookup.get(record.id)!)
    : usableRecords
  const dueField = type.fields.find(field => field.type === 'date' && field.name === '기한')
    ?? type.fields.find(field => field.type === 'date' && field.name.endsWith('기한'))
  const cardMeta = (record: DocumentRecord) => editableValues(record.type, record.fields)
  const today = localDate()
  const critical = filtered.map(record => ({ record, days: daysUntil(cardMeta(record)[dueField?.name ?? ''], today) }))
    .filter(item => item.days !== undefined && item.days >= 0 && item.days <= 7)
    .sort((a,b) => a.days! - b.days! || documentTitle(a.record).localeCompare(documentTitle(b.record)))[0]
  const groupValue = (record: DocumentRecord) => cardMeta(record)[group?.name ?? '']
  const lanes = choices.map(value => ({ value, cards: filtered.filter(record => groupValue(record) === value) }))
  const other = filtered.filter(record => !choices.includes(String(groupValue(record))))
  const first = critical?.record ?? filtered[0]
  const selectedColumn = choices.includes(column ?? '') ? column
    : lanes.find(lane => first && lane.value === groupValue(first))?.value ?? choices[0]

  useEffect(() => {
    if (!active || !showingBoard) return
    const row = chipRow.current
    const chip = row?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    if (row && chip) {
      const chipBounds = chip.getBoundingClientRect()
      const rowBounds = row.getBoundingClientRect()
      if (chipBounds.left < rowBounds.left) row.scrollLeft += chipBounds.left - rowBounds.left
      if (chipBounds.right > rowBounds.right) row.scrollLeft += chipBounds.right - rowBounds.right
    }
  }, [active, showingBoard, selectedColumn])

  useLayoutEffect(() => {
    if (active && showingBoard && selectedColumn && boardBody.current && !matchMedia('(min-width: 900px)').matches) {
      boardBody.current.scrollTop = scroll.current.get(selectedColumn) ?? 0
    }
  }, [active, showingBoard, selectedColumn])

  function chooseColumn(value: string) {
    if (selectedColumn && boardBody.current && !matchMedia('(min-width: 900px)').matches) {
      scroll.current.set(selectedColumn, boardBody.current.scrollTop)
    }
    setColumn(value)
  }

  function issues(change: ReturnType<typeof inspectBoardChange>) {
    if (change.kind === 'blocked') return change.issues.map(issue => `${issue.field.name} · ${question[issue.code === 'read-only' ? 'type' : issue.code]}`).join(' / ')
    if (change.kind === 'invalid') return t.invalid
    if (change.kind === 'unchanged') return t.unchanged
    return ''
  }

  async function move(record: DocumentRecord, value: string, clearProposal = false) {
    if (!group || pending.current || record.id === localSeedId) return
    const change = inspectBoardChange(record, group, value)
    if (change.kind !== 'ready') {
      setExpanded(record.id)
      setCardError({ id: record.id, message: issues(change) })
      return
    }
    pending.current = true
    setSaving(true)
    setCardError(undefined)
    try {
      // The selected transition is the user's change request.
      const updated = await saveRevision(record, change.snapshot, 'request', accountId)
      onSaved(updated)
      setColumn(value)
      if (clearProposal) {
        setProposal(undefined)
        setCommand('')
      } else {
        setProposal(current => current?.selected?.id === record.id ? undefined : current)
      }
    } catch {
      setExpanded(record.id)
      setCardError({ id: record.id, message: t.failure })
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  function review(text: string) {
    if (pending.current || !group) return
    setCommand(text)
    const parsed = parseBoardCommand(text, choices)
    setCardError(undefined)
    setProposal(undefined)
    setCommandError(parsed ? '' : t.unknown)
    if (!parsed) return
    const visible = filtered.filter(record => record.id !== localSeedId)
    const matches = parsed.target ? visible.filter(record => matchesBoardTarget(record, parsed.target)) : visible
    setProposal({ value: parsed.value, candidates: matches.length ? matches : visible,
      selected: matches.length === 1 && parsed.target ? matches[0] : undefined, unmatched: matches.length === 0 })
  }
  const voice = useBoardVoice(active && showingBoard, { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP' }[locale], review)
  const proposed = proposal?.selected
  const preview = group && proposed && proposal ? inspectBoardChange(proposed, group, proposal.value) : undefined

  function card(record: DocumentRecord) {
    const values = cardMeta(record)
    const open = expanded === record.id
    const title = documentTitle(record) || record.id
    const metadata = [dueField, ...['담당', '우선순위'].map(name => type.fields.find(field => field.name === name))]
    const lookupValues = lookupsFor?.(record)
    return <article key={record.id} className="board-card" data-expanded={open} draggable={showingBoard && record.id !== localSeedId}
      onDragStart={event => {
        if (pending.current || !matchMedia(finePointer).matches) { event.preventDefault(); return }
        event.dataTransfer.setData(dragFormat, record.id)
        event.dataTransfer.effectAllowed = 'move'
      }}>
      <button type="button" className="board-card-main" aria-expanded={showingBoard ? open : undefined}
        onClick={() => {
          if (!showingBoard) onOpen(record)
          else { setExpanded(open ? undefined : record.id); setCardError(undefined) }
        }}>
        <strong>{title}</strong>
        <span className="board-card-meta">{metadata.map(field => {
          if (!field || values[field.name] === undefined || values[field.name] === '') return null
          return <span key={field.name} className={field.name === '우선순위' ? 'board-priority' : undefined}>
            {field.name} <b>{String(values[field.name])}</b>
            {field === dueField && critical?.record.id === record.id && showingBoard &&
              <span className="board-deadline">{critical.days === 0 ? 'D-Day' : `D-${critical.days}`}</span>}
          </span>
        })}
        {lookupFields(record).fields.filter(field => field.glass).map(field =>
          <span key={field.name}>{field.name} <b><LookupValue result={lookupValues?.[field.name]} locale={locale} /></b></span>)}
        </span>
      </button>
      {showingBoard && open && <div className="board-card-actions">
        {record.id !== localSeedId && <div className="board-status-chips" role="group" aria-label={group.name}>
          {choices.map(value => <button type="button" key={value} aria-pressed={values[group.name] === value}
            disabled={saving || values[group.name] === value} onClick={() => void move(record, value)}>{value}</button>)}
        </div>}
        {cardError?.id === record.id && <p className="board-question" role="alert">{cardError.message}</p>}
        <Button type="button" variant="ghost" onClick={() => onOpen(record)}>{t.open}</Button>
      </div>}
    </article>
  }

  return <section className="type-board" hidden={!active} aria-label={t.browse}>
    <header className="board-header">
      <button type="button" className="board-back" aria-label={t.close} onClick={onClose}><ArrowLeft aria-hidden="true" /></button>
      <select aria-label={t.type} value={type.key} onChange={event => onType(event.target.value)}>
        {types.map(item => <option key={item.key} value={item.key}>{item.name}</option>)}
      </select>
      <div className="board-segments" role="group" aria-label={t.switch}>
        <button type="button" aria-pressed={!showingBoard} onClick={() => onBoard(false)}>{t.list}</button>
        <button type="button" aria-pressed={showingBoard} disabled={!group} aria-describedby={!group ? id : undefined}
          onClick={() => onBoard(true)}>{t.board}</button>
        <button type="button" aria-pressed={false} aria-haspopup="dialog" onClick={onMap}>{t.map}</button>
      </div>
    </header>
    {!group && <p className="board-note" id={id}>{t.none}</p>}
    {showingBoard && groups.length > 1 && <label className="board-group">{t.group}
      <select value={group.name} onChange={event => {
        setGroup(event.target.value); setColumn(undefined); setProposal(undefined); scroll.current.clear()
      }}>{groups.map(field => <option key={field.name}>{field.name}</option>)}</select>
    </label>}
    <div className="board-filters">
      <SearchConditions query={query} editing={editing} scope={type.fields} records={allRecords} locale={locale}
        onEditing={setEditing} onChange={next => { setQuery(next); setProposal(undefined) }} />
    </div>
    {showingBoard ? <>
      <div className="board-column-chips" role="group" aria-label={t.columns} ref={chipRow}>
        {lanes.map(lane => <button type="button" key={lane.value} aria-pressed={selectedColumn === lane.value}
          onClick={() => chooseColumn(lane.value)}>{lane.value} <b>{lane.cards.length}</b></button>)}
      </div>
      <div className="board-body" ref={boardBody} onScroll={event => {
        if (selectedColumn && !matchMedia('(min-width: 900px)').matches) scroll.current.set(selectedColumn, event.currentTarget.scrollTop)
      }}>
        <div className="board-lanes" style={{ '--board-columns': lanes.length } as CSSProperties}>
          {lanes.map(lane => <section className="board-lane" data-active={selectedColumn === lane.value} key={lane.value}
            aria-label={lane.value}
            onDragOver={event => {
              if (matchMedia(finePointer).matches && event.dataTransfer.types.includes(dragFormat)) event.preventDefault()
            }}
            onDrop={event => {
              if (!matchMedia(finePointer).matches) return
              event.preventDefault()
              const card = filtered.find(record => record.id === event.dataTransfer.getData(dragFormat))
              if (card && groupValue(card) !== lane.value) void move(card, lane.value)
            }}>
            <h2>{lane.value} <b>{lane.cards.length}</b></h2>
            {lane.cards.length ? lane.cards.map(card) : <p className="board-empty">{t.empty}</p>}
          </section>)}
        </div>
        {!!other.length && <section className="board-unassigned"><h2>{t.ungrouped}</h2>{other.map(card)}</section>}
      </div>
      {(proposal || commandError || voice.unavailable || voice.listening) && <div className="board-confirmation" aria-live="polite">
        {voice.listening && <p>{t.listening}</p>}
        {voice.unavailable && <p>{t.voiceUnavailable}</p>}
        {commandError && <p className="board-question">{commandError}</p>}
        {proposal && <section aria-label={t.confirm}>
          <h2>{t.confirm}</h2>
          {!proposed ? <>
            <p>{proposal.unmatched ? t.noMatch : t.choose}</p>
            <div className="board-status-chips">{proposal.candidates.map(record =>
              <button type="button" key={record.id} onClick={() => setProposal({ ...proposal, selected: record })}>
                {documentTitle(record)}
                {proposal.candidates.some(other => other.id !== record.id && documentTitle(other) === documentTitle(record))
                  && <> · {record.id.slice(-6)}</>}
              </button>)}</div>
          </> : <>
            <p><strong>{documentTitle(proposed)}</strong> · {group.name} · {String(groupValue(proposed) ?? '—')} → {proposal.value}</p>
            <p className={preview?.kind === 'ready' ? 'board-passed' : 'board-question'}>
              {preview?.kind === 'ready' ? t.pass : preview && issues(preview)}
            </p>
            {cardError?.id === proposed.id && <p className="board-question" role="alert">{cardError.message}</p>}
          </>}
          <div className="board-confirm-actions">
            <Button type="button" variant="outline" disabled={saving} onClick={() => { setProposal(undefined); setCommand(''); setCardError(undefined) }}>
              {t.cancel}
            </Button>
            {proposed && <Button type="button" className="board-approve" disabled={saving || preview?.kind !== 'ready'}
              onClick={() => void move(proposed, proposal.value, true)}>{t.approve}</Button>}
          </div>
        </section>}
      </div>}
      <div className="board-composer">
        <form className="composer" onSubmit={event => { event.preventDefault(); review(command) }}>
          <input aria-label={t.command} placeholder={t.command} value={command} disabled={saving}
            onChange={event => { setCommand(event.target.value); setProposal(undefined); setCommandError('') }} />
          <Button type="button" variant="ghost" size="icon" aria-label={t.mic} aria-pressed={voice.listening}
            onClick={() => void voice.listen()}><Mic aria-hidden="true" /></Button>
          <Button type="submit" className="board-approve" size="icon" aria-label={t.send} disabled={!command.trim() || saving}>
            <ArrowUp aria-hidden="true" />
          </Button>
        </form>
      </div>
    </> : <div className="board-list">{filtered.length ? filtered.map(card) : <p className="board-empty">{t.empty}</p>}</div>}
  </section>
}
