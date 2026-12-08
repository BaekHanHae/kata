import { manageCell } from '../core/cell-management'
import type { CloudDocument } from '../core/sync-documents'
import { TradeReviewForm } from './trade-review'
import { calculatedTax, tradeType, type EvidenceBook } from '../core/trade-review'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from './ui/button'
import { fetchRevisionHistory } from '../core/cell-sync'
import { documentTitle } from '../core/document-search'
import { localSeedId } from '../core/sync-documents'
import { listRevisionHistory, saveRevision, type DocumentRecord } from '../core/store'
import { diffFields, editableFields, editableValues, isImportant, mergeRevisions, revisionData, revisionReasons, valuesForRevision, type RevisionReason } from '../core/revision'
import { validate, type Candidates, type EstimateItem, type Field } from '../core/validator'

const copy = {
  en: {
    edit: 'Edit', history: 'Revision history', revision: 'Revision', initial: 'Original', guest: 'Guest', unknown: 'Unknown',
    restore: 'Restore this revision', save: 'Check and save revision', cancel: 'Cancel', reason: 'Reason',
    reasons: ['Correction', 'Change request', 'Other'], required: 'Fill in this field.', date: 'Enter a valid date.',
    invalid: 'Invalid value. Check the field and try again.', unchanged: 'Choose a different value.',
    failed: 'Could not save. Reopen the latest document and check any references.',
    locked: 'Items in a paid invoice are locked. Change its status first.',
    pick: 'Choose…', add: 'Add item', remove: 'Remove', branch: 'This document has concurrent revisions. Both changes are kept.',
    loading: 'Loading history…', unavailable: 'Cloud history unavailable. Showing revisions on this device.',
    item: 'Item', quantity: 'Quantity', price: 'Unit price',
    merge: 'Merge this revision', current: 'Current', other: 'Other revision',
  },
  ko: {
    edit: '편집', history: '개정 이력', revision: '개정', initial: '최초 저장', guest: '게스트', unknown: '알 수 없음',
    restore: '이 개정으로 되돌리기', save: '검사하고 개정 저장', cancel: '취소', reason: '변경 사유',
    reasons: ['정정', '변경 요청', '기타'], required: '이 칸을 채워 주세요.', date: '올바른 날짜를 입력하세요.',
    invalid: '유효하지 않은 값입니다. 칸을 확인하세요.', unchanged: '다른 값을 선택하세요.',
    failed: '저장하지 못했습니다. 최신 문서를 열고 참조를 확인하세요.',
    locked: '입금완료 청구서의 항목은 잠겨 있습니다. 먼저 상태를 변경하세요.',
    pick: '선택하세요', add: '항목 추가', remove: '삭제', branch: '동시에 생긴 개정을 모두 보관했습니다.',
    loading: '개정 이력 불러오는 중…', unavailable: '동기화 이력을 가져오지 못했습니다. 이 기기의 이력을 표시합니다.',
    item: '품목', quantity: '수량', price: '단가',
    merge: '이 개정 합치기', current: '현재 값', other: '다른 개정 값',
  },
  ja: {
    edit: '編集', history: '改訂履歴', revision: '改訂', initial: '初回保存', guest: 'ゲスト', unknown: '不明',
    restore: 'この改訂に戻す', save: '確認して改訂を保存', cancel: 'キャンセル', reason: '変更理由',
    reasons: ['訂正', '変更依頼', 'その他'], required: 'この項目を入力してください。', date: '有効な日付を入力してください。',
    invalid: '入力した値を確認してください。', unchanged: '別の値を選んでください。',
    failed: '保存できませんでした。最新の文書を開き、参照を確認してください。',
    locked: '入金済みの請求書の明細はロックされています。先に状態を変更してください。',
    pick: '選択してください', add: '項目を追加', remove: '削除', branch: '同時に作成された改訂は両方とも保存されています。',
    loading: '履歴を読み込み中…', unavailable: '同期履歴を取得できませんでした。この端末の履歴を表示します。',
    item: '品目', quantity: '数量', price: '単価',
    merge: 'この改訂を統合', current: '現在の値', other: '別の改訂の値',
  },
} as const
type Locale = keyof typeof copy
type Labels = typeof copy[Locale]

export function displayRevisionValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—'
  if (Array.isArray(value)) return value.map(item => typeof item === 'object' && item !== null
    ? `${item.품목} × ${item.수량} @ ${item.단가}円` : String(item)).join(' · ')
  return String(value)
}

function FieldControl({ field, value, records, onChange, t }: {
  field: Field; value: unknown; records: DocumentRecord[]; onChange: (value: unknown) => void; t: Labels
}) {
  if (field.type === 'status') return <div className="ask-options">{field.values?.map(option =>
    <Button key={option} type="button" variant="outline" aria-pressed={value === option}
      onClick={() => onChange(option)}>{option}</Button>)}</div>
  if (field.type === 'ref') return <select aria-label={field.name} value={typeof value === 'string' ? value : ''} onChange={event => onChange(event.target.value || undefined)}>
    <option value="">{t.pick}</option>
    {typeof value === 'string' && !records.some(record => value === `doc:${record.id}`) && <option value={value}>{value}</option>}
    {records.map(record => <option key={record.id} value={`doc:${record.id}`}>{documentTitle(record)}</option>)}
  </select>
  if (field.type === 'list' || field.type === 'items') {
    const values: unknown[] = Array.isArray(value) ? value : []
    const update = (index: number, item: unknown) => onChange(values.map((other, pos) => pos === index ? item : other))
    return <div className="revision-list">
      {values.map((item, index) => <div key={index} className="revision-item">
        {field.type === 'list' ? <input aria-label={`${field.name} ${index + 1}`} value={String(item)} onChange={e => update(index, e.target.value)} />
          : <div className="revision-money">{(['품목', '수량', '단가'] as const).map((key, i) => {
            const label = [t.item, t.quantity, t.price][i]
            return <label key={key}>{label} {index + 1}<input type={key === '품목' ? 'text' : 'number'}
              value={(item as EstimateItem)[key]} onChange={e => update(index, { ...(item as EstimateItem),
                [key]: key === '품목' ? e.target.value : e.target.value === '' ? '' : Number(e.target.value) })} /></label>
          })}</div>}
        <Button type="button" variant="outline" onClick={() => onChange(values.filter((_, pos) => pos !== index))}>{t.remove}</Button>
      </div>)}
      <Button type="button" variant="outline" onClick={() => onChange([...values, field.type === 'list' ? '' : { 품목: '', 수량: '', 단가: '' }])}>{t.add}</Button>
    </div>
  }
  const text = typeof value === 'number' || typeof value === 'string' ? value : ''
  if (field.type === 'text') return <textarea aria-label={field.name} rows={3} value={text} onChange={e => onChange(e.target.value)} />
  return <input aria-label={field.name} type={field.type === 'date' || field.type === 'number' ? field.type : 'text'}
    step={field.type === 'number' ? 'any' : undefined} value={text}
    onChange={e => onChange(field.type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value)} />
}

export function RevisionPanel({ record, accountId, synced, locale, records, onSaved, children }: {
  record: DocumentRecord; accountId?: string; synced: boolean; locale: Locale; records: DocumentRecord[];
  onSaved: (record: DocumentRecord) => void; children: (edit: (field: Field) => void) => ReactNode
}) {
  const t = copy[locale]
  const [field, setField] = useState<Field>()
  const [restore, setRestore] = useState<Candidates>()
  const [merge, setMerge] = useState<{ id: string; plan: ReturnType<typeof mergeRevisions> }>()
  const [mergeChoices, setMergeChoices] = useState<Record<string, 'left' | 'right'>>({})
  const [value, setValue] = useState<unknown>()
  const [reason, setReason] = useState<RevisionReason>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [history, setHistory] = useState<Awaited<ReturnType<typeof listRevisionHistory>>>()
  const [historyFailed, setHistoryFailed] = useState(false)

  useEffect(() => {
    if (!historyOpen) return
    const control = new AbortController()
    async function read() {
      try {
        const local = await listRevisionHistory(record.id, accountId)
        if (!control.signal.aborted) setHistory(local)
        if (accountId && synced) {
          await fetchRevisionHistory(record.id, accountId, control.signal)
          const complete = await listRevisionHistory(record.id, accountId)
          if (!control.signal.aborted) { setHistory(complete); setHistoryFailed(false) }
        }
      } catch { if (!control.signal.aborted) setHistoryFailed(true) }
    }
    void read()
    return () => control.abort()
  }, [historyOpen, accountId, synced, record.id, record.revisionId])

  const clear = () => {
    setField(undefined); setRestore(undefined); setMerge(undefined); setMergeChoices({}); setReason(undefined); setError('')
  }
  const fields = editableFields(record.type, record.fields)
  const values = editableValues(record.type, record.fields)
  const editable = field && Object.hasOwn(values, field.name) ? values[field.name] : undefined
  const edit = (next: Field) => {
    clear()
    setField(next)
    setValue(Object.hasOwn(values, next.name) ? values[next.name] : undefined)
  }
  const disabled = record.type === '청구서' && values.상태 === '입금완료' && field?.type === 'items'
  const proposed = { ...values }
  if (field) {
    const normalized = typeof value === 'string' ? value.trim() : value
    if (normalized === undefined || normalized === '' || (Array.isArray(normalized) && !normalized.length)) delete proposed[field.name]
    else Object.defineProperty(proposed, field.name, { value: normalized, enumerable: true, configurable: true })
  }
  const mergeValues = merge && { ...editableValues(record.type, merge.plan.values) }
  if (mergeValues) for (const choice of merge!.plan.choices) {
    const pick = Object.hasOwn(mergeChoices, choice.field.name) ? mergeChoices[choice.field.name] : 'left'
    const selected = choice[pick]
    if (selected === undefined) delete mergeValues[choice.field.name]
    else Object.defineProperty(mergeValues, choice.field.name, { value: selected, enumerable: true, configurable: true })
  }
  const snapshot = restore ?? valuesForRevision(record, mergeValues ?? proposed)
  const candidate = tradeType(record.type) && snapshot.상태 !== '취소'
    ? { ...snapshot, 소비세: calculatedTax(record.type, snapshot) } : snapshot
  const mergeReady = !merge || merge.plan.choices.every(choice => Object.hasOwn(mergeChoices, choice.field.name))
  const changes = diffFields(record.type, record.fields, candidate)
  const requiresReason = field ? isImportant(field) : changes.some(change => isImportant(change.field))
  const refTargets = records.filter(target => target.id !== record.id && target.id !== localSeedId
    && (!['근거견적', '개정원본'].includes(field?.name ?? '') || target.type === '견적서'))
  async function save(approval?: { evidence: EvidenceBook; selected: string[]; individual: string[] }) {
    setError('')
    if (busy || !mergeReady) return
    const issues = validate(fields, editableValues(record.type, candidate))
    if (issues.length) {
      const issue = issues[0]
      setError(issue.field.type === 'date' ? t.date : issue.code === 'required' ? t.required : t.invalid)
      return
    }
    if (!changes.length && !merge) { setError(t.unchanged); return }
    if (requiresReason && !reason) { setError(t.reason); return }
    setBusy(true)
    try {
      if (accountId && record.review?.codecApproval && !merge) {
        const { document } = await manageCell<{ document: CloudDocument }>(accountId, 'drafts', 'POST', {
          action: 'confirm-codec-revision', documentId: record.id, baseRevision: record.revisionId ?? record.id,
          reportId: record.review.codecApproval.reportId, snapshot: candidate,
          reason: requiresReason ? reason : undefined, ...approval,
        })
        onSaved({ ...record, fields: candidate, revisionId: document.id, updatedAt: document.updated_at, review: document.review })
      } else {
        onSaved(await saveRevision(record, candidate, requiresReason ? reason : undefined, accountId, merge?.id,
          approval && { candidate: { evidence: approval.evidence }, selected: approval.selected, individual: approval.individual }))
      }
      clear()
    } catch (e) { setError(e instanceof Error && e.message === 'locked' ? t.locked : e instanceof Error && /^(stale-base-revision|stale-confirmation)$/.test(e.message) ? e.message : t.failed) }
    finally { setBusy(false) }
  }
  const revisions = history?.revisions ?? []
  const parents = new Set(revisions.flatMap(item => {
    const { 이전, 합친개정 } = revisionData(item.fields)
    return [이전, 합친개정]
  }))
  const leaves = revisions.filter(item => !parents.has(`doc:${item.id}`))
  const branched = leaves.length > 1
  const current = leaves.find(item => item.id === record.revisionId)
  return <div className="revision-panel">
    {children(edit)}
    {fields.length > 0 && <div className="revision-controls">
      {(field || restore || merge) && <form className="revision-editor" noValidate onSubmit={event => { event.preventDefault(); if (!tradeType(record.type)) void save() }}>
        <h4>{field ? `${t.edit} · ${field.name}` : merge ? t.merge : t.restore}</h4>
        {disabled ? <p role="alert">{t.locked}</p> : <>
          {field && <><p>{displayRevisionValue(editable)}</p><FieldControl field={field} value={value} records={refTargets} onChange={setValue} t={t} /></>}
          {merge?.plan.choices.map(choice => <fieldset key={choice.field.name}>
            <legend>{choice.field.name}</legend>
            {(['left', 'right'] as const).map((key, index) => <Button type="button" variant="outline" key={key}
              aria-pressed={Object.hasOwn(mergeChoices, choice.field.name) && mergeChoices[choice.field.name] === key}
              onClick={() => setMergeChoices(previous => ({ ...previous, [choice.field.name]: key }))}>
              {index === 0 ? t.current : t.other} · {displayRevisionValue(choice[key])}
            </Button>)}
          </fieldset>)}
          {requiresReason && <fieldset><legend>{t.reason}</legend><div className="ask-options">
            {revisionReasons.map((code, index) => <Button type="button" variant="outline" key={code}
              aria-pressed={reason === code} onClick={() => setReason(code)}>{t.reasons[index]}</Button>)}
          </div></fieldset>}
          {error && <p role="alert">{error}</p>}
          {!tradeType(record.type) && <Button type="submit" disabled={busy || !mergeReady}>{t.save}</Button>}
        </>}
        <Button type="button" variant="ghost" onClick={clear}>{t.cancel}</Button>
      </form>}
      {(field || restore || merge) && tradeType(record.type) && !disabled && <TradeReviewForm
        key={JSON.stringify(candidate)} type={record.type} fields={candidate} candidate={{ evidence: {} }}
        previous={record.review} actor={accountId} locale={locale} busy={busy} onConfirm={(evidence, selected, individual) =>
          void save({ evidence, selected, individual })} />}
      <details onToggle={event => setHistoryOpen(event.currentTarget.open)}>
        <summary>{t.history}</summary>
        {historyOpen && <>
          {!history && !historyFailed && <p>{t.loading}</p>}
          {historyFailed && <p role="status">{t.unavailable}</p>}
          {branched && <p role="status">{t.branch}</p>}
          {history?.root && <ol className="revision-history">
            <li><strong>{t.revision} 1 · {t.initial}</strong><p>{history.root.createdAt} · {t.unknown}</p>
              {record.revisionId && <Button type="button" variant="outline" onClick={() => { clear(); setRestore(history.root.fields) }}>{t.restore}</Button>}
            </li>
            {revisions.map(item => {
              const rev = revisionData(item.fields)
              const previous = revisions.find(parent => `doc:${parent.id}` === rev.이전)
              const prior = previous ? revisionData(previous.fields).값 : history.root.fields
              const changes = previous || rev.이전 === rev.원본 ? diffFields(record.type, prior, rev.값) : []
              return <li key={item.id}><strong>{t.revision} {rev.차수}</strong>
                <p>{item.createdAt} · {rev.작성자 === 'guest' ? t.guest : rev.작성자}
                  {rev.사유 && <> · {t.reasons[revisionReasons.indexOf(rev.사유)]}</>}</p>
                {changes.map(({ field, oldValue, newValue }) => <p key={field.name}>{field.name}: {displayRevisionValue(oldValue)} → {displayRevisionValue(newValue)}</p>)}
                {item.id !== record.revisionId && <Button type="button" variant="outline" onClick={() => { clear(); setRestore(rev.값) }}>{t.restore}</Button>}
                {branched && current && item.id !== current.id && leaves.includes(item) && <Button type="button" variant="outline"
                  onClick={() => { clear(); setMerge({ id: item.id, plan: mergeRevisions(history.root, current, item, revisions) }) }}>
                  {t.merge}
                </Button>}
              </li>
            })}
          </ol>}
        </>}
      </details>
    </div>}
  </div>
}
