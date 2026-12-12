import type { LookupValues } from '../core/document-lookups'
import { LookupSource, LookupValue } from './document-lookups'
import { useId, useState, type RefObject } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { Button } from './ui/button'
import { customDocumentDetails, customDefinitionType, customFieldKinds, definitionError, type CustomDefinition, type CustomField } from '../core/custom-type'
import { extractFieldCandidates, type FieldCandidate } from '../core/custom-field-candidates'
import { documentTitle } from '../core/document-search'
import { saveCustomDefinition, saveCustomDocument, type DocumentRecord } from '../core/store'
import { localSeedId } from '../core/sync-documents'
import { validate, type Candidates, type Field } from '../core/validator'

const copy = {
  en: {
    newType: 'New type', types: 'Document types', name: 'Type name', fields: 'Fields', fieldName: 'Field name',
    kind: 'Value kind', required: 'Required', optional: 'Optional', add: 'Add field', save: 'Save type',
    up: 'Move up', down: 'Move down', remove: 'Remove field', choices: 'Choices (one per line)', preview: 'Preview',
    empty: 'Empty', rules: 'Required fields must be filled before saving.', readOnly: 'Built-in type · read only',
    edit: 'Edit type', close: 'Close', mode: 'Fill in the fields to create a document of this type.',
    pick: 'Choose…', saveDoc: 'Check and save document', missing: 'Fill in this field.', invalid: 'Check the value.',
    nameError: 'Enter a unique type name of 1–40 characters.', fieldError: 'Add fields with unique names of 1–40 characters.',
    choiceError: 'Enter at least one choice and remove duplicates.', failed: 'Could not save. Check the fields and references.',
    candidates: 'Content field suggestions', candidateHint: 'Confirm each field to add it.',
    definitionSentence: 'Type definition sentence', documentSentence: 'Example document sentence',
    suggest: 'Suggest fields', noCandidates: 'No content field suggestions. Add fields manually below.',
    missingName: 'Enter a type name above.', missingChoices: 'Enter the status choices in the field list.',
    confirm: 'Confirm', exclude: 'Exclude', confirmed: 'Confirmed', excluded: 'Excluded',
    kinds: ['Short text', 'Long text', 'Number', 'Date', 'Choices', 'Document reference', 'List'],
  },
  ko: {
    newType: '새 타입', types: '문서 타입', name: '타입 이름', fields: '칸 목록', fieldName: '칸 이름',
    kind: '값 종류', required: '필수', optional: '선택', add: '칸 추가', save: '타입 저장',
    up: '위로', down: '아래로', remove: '칸 삭제', choices: '선택지 (한 줄에 하나)', preview: '미리보기',
    empty: '비어 있음', rules: '필수 칸을 채워야 저장할 수 있습니다.', readOnly: '내장 타입 · 보기 전용',
    edit: '타입 편집', close: '닫기', mode: '이 타입은 칸을 채워 문서를 작성합니다.',
    pick: '선택하세요', saveDoc: '검사하고 문서 저장', missing: '이 칸을 채워 주세요.', invalid: '값을 확인해 주세요.',
    nameError: '중복되지 않는 타입 이름을 1~40자로 입력하세요.', fieldError: '중복되지 않는 1~40자 이름으로 칸을 추가하세요.',
    choiceError: '선택지를 한 개 이상 입력하고 중복을 지우세요.', failed: '저장하지 못했습니다. 칸과 참조를 확인하세요.',
    candidates: '내용 칸 후보', candidateHint: '확인한 칸만 추가됩니다.',
    definitionSentence: '타입 정의 문장', documentSentence: '문서 예시 문장',
    suggest: '칸 후보 제안', noCandidates: '내용 칸 후보 없음 — 직접 추가해 주세요.',
    missingName: '위에 타입 이름을 입력해 주세요.', missingChoices: '칸 목록에 상태 선택지를 입력해 주세요.',
    confirm: '확인', exclude: '제외', confirmed: '확인됨', excluded: '제외됨',
    kinds: ['짧은 글', '긴 글', '숫자', '날짜', '선택지', '문서 참조', '목록'],
  },
  ja: {
    newType: '新しい型', types: '文書の型', name: '型の名前', fields: '項目一覧', fieldName: '項目名',
    kind: '値の種類', required: '必須', optional: '任意', add: '項目を追加', save: '型を保存',
    up: '上へ', down: '下へ', remove: '項目を削除', choices: '選択肢（1行に1つ）', preview: 'プレビュー',
    empty: '未入力', rules: '保存するには必須項目を入力してください。', readOnly: '組み込みの型・閲覧のみ',
    edit: '型を編集', close: '閉じる', mode: '項目を入力して、この型の文書を作成します。',
    pick: '選択してください', saveDoc: '確認して文書を保存', missing: 'この項目を入力してください。', invalid: '値を確認してください。',
    nameError: '重複しない型の名前を1〜40文字で入力してください。', fieldError: '重複しない1〜40文字の名前で項目を追加してください。',
    choiceError: '選択肢を1つ以上入力し、重複を削除してください。', failed: '保存できませんでした。項目と参照を確認してください。',
    candidates: '内容項目の候補', candidateHint: '確認した項目だけが追加されます。',
    definitionSentence: '型を定義する文', documentSentence: '文書の例文',
    suggest: '項目を提案', noCandidates: '内容項目の候補がありません。下から手動で追加してください。',
    missingName: '上に型の名前を入力してください。', missingChoices: '項目一覧に状態の選択肢を入力してください。',
    confirm: '確認', exclude: '除外', confirmed: '確認済み', excluded: '除外済み',
    kinds: ['短文', '長文', '数値', '日付', '選択肢', '文書参照', 'リスト'],
  },
} as const

export const typeLabels = copy
type Locale = keyof typeof copy
type Labels = typeof copy[Locale]
type Entry = { definition: CustomDefinition; record: DocumentRecord }
export type TypePanel = { mode: 'new' } | { mode: 'library' } | { mode: 'edit'; entry: Entry } | { mode: 'write'; entry: Entry } | { mode: 'builtin'; name: string; fields: Field[] }

function TypePreview({ name, fields, t }: { name: string; fields: Field[]; t: Labels }) {
  return <aside className="type-preview">
    <h3>{t.preview}</h3>
    <div className="type-preview-paper">
      <h4>{name || t.name}</h4>
      <dl>{fields.map((field, index) => <div key={index}>
        <dt>{field.name || t.fieldName}</dt>
        <dd className={field.required ? 'type-required' : undefined}>
          {field.type === 'status' && field.values?.length ? field.values.join(' / ') : field.required ? t.empty : '—'}
          {field.required && <> · {t.required}</>}
        </dd>
      </div>)}</dl>
    </div>
    <p>{t.rules}</p>
    <p>{t.required} · {fields.filter(field => field.required).length}</p>
  </aside>
}

type ReviewedCandidate = FieldCandidate & { decision?: 'confirmed' | 'excluded' }

function CandidateReview({ t, name, fields, onConfirm }: {
  t: Labels; name: string; fields: CustomField[]; onConfirm: (candidate: FieldCandidate) => void
}) {
  const id = useId()
  const [definition, setDefinition] = useState('')
  const [document, setDocument] = useState('')
  const [candidates, setCandidates] = useState<ReviewedCandidate[] | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const choices = fields.filter(field => field.type === 'status')
  const missingChoices = choices.some(field => !field.values?.length)
    || (!choices.length && /상태|\bstatus\b|状態/iu.test(definition))

  function decide(candidate: ReviewedCandidate, decision: NonNullable<ReviewedCandidate['decision']>) {
    if (candidate.decision) return
    if (decision === 'confirmed') onConfirm(candidate)
    setCandidates(current => current?.map(row => row.name === candidate.name ? { ...row, decision } : row) ?? null)
    setAnnouncement(`${candidate.name} · ${t[decision]}`)
  }

  return <fieldset className="type-candidates">
    <legend>{t.candidates}</legend>
    <label htmlFor={id + '-definition'}>{t.definitionSentence}</label>
    <textarea id={id + '-definition'} name="definition-sentence" rows={2} value={definition} onChange={event => {
      setDefinition(event.target.value)
      setCandidates(null)
      setAnnouncement('')
    }} />
    <label htmlFor={id + '-document'}>{t.documentSentence}</label>
    <textarea id={id + '-document'} name="document-sentence" rows={2} value={document} onChange={event => {
      setDocument(event.target.value)
      setCandidates(null)
      setAnnouncement('')
    }} />
    <Button type="button" variant="outline" onClick={() => {
      setCandidates(extractFieldCandidates(definition, document))
      setAnnouncement('')
    }}>{t.suggest}</Button>
    <div className="type-candidate-feedback" role="status">
      {candidates && <>
        <p>{candidates.length ? t.candidateHint : t.noCandidates}</p>
        {!name.trim() && <p>{t.missingName}</p>}
        {missingChoices && <p>{t.missingChoices}</p>}
      </>}
      <span className="sr-only">{announcement}</span>
    </div>
    {!!candidates?.length && <ul className="type-candidate-list">{candidates.map(candidate => <li key={candidate.name}
      className="type-candidate" data-decision={candidate.decision}>
      <div className="type-candidate-name">
        <strong>{candidate.name}</strong>
        <small>{candidate.source === 'definition' ? t.definitionSentence : t.documentSentence} <q>{candidate.excerpt}</q></small>
      </div>
      <span className="type-candidate-kind">{t.kinds[customFieldKinds.indexOf(candidate.kind)]}</span>
      {candidate.decision ? <span className="type-candidate-result">{t[candidate.decision]}</span>
        : <div className="type-candidate-actions">
          <Button type="button" size="sm" aria-label={`${t.confirm} · ${candidate.name}`}
            onClick={() => decide(candidate, 'confirmed')}>{t.confirm}</Button>
          <Button type="button" size="sm" variant="outline" aria-label={`${t.exclude} · ${candidate.name}`}
            onClick={() => decide(candidate, 'excluded')}>{t.exclude}</Button>
        </div>}
    </li>)}</ul>}
  </fieldset>
}

function DefinitionForm({ initial, t, accountId, onSaved }: {
  initial?: CustomDefinition; t: Labels; accountId?: string; onSaved: (record: DocumentRecord) => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [rows, setRows] = useState(() => (initial?.fields ?? []).map(field => ({
    id: crypto.randomUUID(), field, options: field.values?.join('\n') ?? '',
  })))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fields = rows.map(({ field, options }) => ({
    name: field.name.trim(), type: field.type, required: field.required,
    ...(field.glass !== undefined ? { glass: field.glass } : {}),
    ...(field.type === 'lookup' ? { lookup: field.lookup } : {}),
    ...(field.type === 'status' ? { values: options.split('\n').map(value => value.trim()).filter(Boolean) } : {}),
  }))
  const update = (id: string, changes: Partial<CustomField>) => setRows(current => current.map(row => row.id === id
    ? { ...row, field: { ...row.field, ...changes } } : row))
  const addField = (field: CustomField) => {
    setError('')
    const id = crypto.randomUUID()
    setRows(current => [...current, { id, field, options: '' }])
  }
  function move(index: number, direction: number) {
    setRows(current => {
      const next = [...current]
      const target = index + direction
      const row = next[index]
      next[index] = next[target]
      next[target] = row
      return next
    })
  }
  async function submit() {
    if (busy) return
    const definition = { key: initial?.key ?? crypto.randomUUID(), revision: initial?.revision ?? 1, name: name.trim(), fields }
    const issue = definitionError(definition, undefined, true)
    setError('')
    if (issue) {
      setError(issue === 'name' ? t.nameError : issue === 'field' ? t.fieldError : issue === 'choices' ? t.choiceError : issue)
      return
    }
    setBusy(true)
    try { onSaved(await saveCustomDefinition(definition, accountId)) }
    catch (e) { setError(e instanceof Error && e.message === 'duplicate' ? t.nameError : e instanceof Error && e.message.startsWith('“') ? e.message : t.failed) }
    finally { setBusy(false) }
  }
  return <div className="type-layout">
    <form noValidate onChange={() => setError('')} onSubmit={event => { event.preventDefault(); void submit() }}>
      <label>{t.name}<input value={name} required onChange={event => setName(event.target.value)} /></label>
      <h3>{t.fields}</h3>
      <ol>{rows.map(({ id, field, options }, index) => <li key={id} className="type-field">
        <div className="type-field-controls">
          <label>{t.fieldName}<input value={field.name} required onChange={event => update(id, { name: event.target.value })} /></label>
          <label>{t.kind}<select value={field.type} onChange={event => update(id, { type: event.target.value as CustomField['type'] })}>
            {field.type === 'lookup' && <option value="lookup">Lookup</option>}
            {customFieldKinds.map((kind, pos) => <option key={kind} value={kind}>{t.kinds[pos]}</option>)}
          </select></label>
        </div>
        <div className="type-row-actions">
          <label className="type-checkbox"><input type="checkbox" checked={field.required} onChange={event => update(id, { required: event.target.checked })} />{t.required}</label>
          <Button type="button" variant="ghost" aria-label={t.up} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
          <Button type="button" variant="ghost" aria-label={t.down} disabled={index === rows.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
          <Button type="button" variant="ghost" aria-label={t.remove} onClick={() => {
            setError('')
            setRows(current => current.filter(row => row.id !== id))
          }}><Trash2 /></Button>
        </div>
        {field.type === 'status' && <label>{t.choices}<textarea rows={3} value={options} onChange={event => {
          const options = event.target.value
          setRows(current => current.map(row => row.id === id ? { ...row, options } : row))
        }} /></label>}
      </li>)}</ol>
      <CandidateReview t={t} name={name} fields={fields} onConfirm={candidate =>
        addField({ name: candidate.name, type: candidate.kind, required: false })} />
      <Button type="button" className="type-add" variant="outline"
        onClick={() => addField({ name: '', type: 'word', required: false })}>
        <Plus />{t.add}
      </Button>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" disabled={busy}>{t.save}</Button>
    </form>
    <TypePreview name={name} fields={fields} t={t} />
  </div>
}

function DocumentForm({ entry, records, accountId, t, onSaved }: {
  entry: Entry; records: DocumentRecord[]; accountId?: string; t: Labels; onSaved: (record: DocumentRecord) => void
}) {
  const [raw, setRaw] = useState<Record<string, string>>({})
  const [checked, setChecked] = useState(false)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const id = useId()
  const fields = entry.definition.fields
  const values: Candidates = Object.fromEntries(fields.flatMap(field => {
    const text = Object.hasOwn(raw, field.name) ? raw[field.name].trim() : ''
    if (!text) return []
    return [[field.name, field.type === 'number' ? Number(text)
      : field.type === 'list' ? text.split('\n').map(line => line.trim()).filter(Boolean) : text]]
  }))
  const issues = checked ? validate(fields, values) : []
  const targets = records.filter(record => record.id !== localSeedId && record.type !== customDefinitionType)
  async function submit() {
    if (busy) return
    setChecked(true)
    setFailed(false)
    if (validate(fields, values).length) return
    setBusy(true)
    try { onSaved(await saveCustomDocument(entry.record, values, accountId)) }
    catch { setFailed(true) }
    finally { setBusy(false) }
  }
  return <form noValidate className="custom-document-form" onSubmit={event => { event.preventDefault(); void submit() }}>
    <p>{t.mode}</p>
    {fields.filter(field => field.type !== 'lookup').map((field, index) => {
      const issue = issues.find(item => item.field.name === field.name)
      const errorId = `${id}-${index}`
      const props = {
        value: Object.hasOwn(raw, field.name) ? raw[field.name] : '', required: field.required, 'aria-invalid': !!issue,
        'aria-describedby': issue ? errorId : undefined,
        onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
          const value = event.target.value
          setRaw(current => ({ ...current, [field.name]: value }))
        },
      }
      return <label key={field.name}>{field.name}{field.required && <span className="type-required"> · {t.required}</span>}
        {field.type === 'status' || field.type === 'ref' ? <select {...props}>
          <option value="">{t.pick}</option>
          {field.type === 'status' ? field.values?.map(value => <option key={value}>{value}</option>)
            : targets.map(record => <option key={record.id} value={`doc:${record.id}`}>{documentTitle(record)} · {record.type}</option>)}
        </select> : field.type === 'text' || field.type === 'list' ? <textarea rows={3} {...props} />
          : <input type={field.type === 'word' ? 'text' : field.type} step={field.type === 'number' ? 'any' : undefined} {...props} />}
        {issue && <span id={errorId} role="alert">{issue.code === 'required' ? t.missing : t.invalid}</span>}
      </label>
    })}
    {failed && <p role="alert">{t.failed}</p>}
    <Button type="submit" disabled={busy}>{t.saveDoc}</Button>
  </form>
}

export function TypeDialog({ dialog, panel, locale, entries, builtins, records, accountId, onPanel, onSaved }: {
  dialog: RefObject<HTMLDialogElement | null>; panel: TypePanel; locale: Locale; entries: Entry[];
  builtins: { name: string; fields: Field[] }[]; records: DocumentRecord[]; accountId?: string;
  onPanel: (panel: TypePanel) => void; onSaved: (record: DocumentRecord) => void
}) {
  const t = copy[locale]
  const title = panel.mode === 'new' ? t.newType : panel.mode === 'library' ? t.types
    : panel.mode === 'builtin' ? panel.name : panel.entry.definition.name
  return <dialog ref={dialog} className="type-dialog" aria-labelledby="type-dialog-title">
    <div className="type-dialog-header"><h2 id="type-dialog-title">{title}</h2>
      <Button type="button" variant="outline" onClick={() => dialog.current?.close()}>{t.close}</Button>
    </div>
    {panel.mode === 'library' && <div className="type-library">
      <Button type="button" onClick={() => onPanel({ mode: 'new' })}>{t.newType}</Button>
      {builtins.map(item => <Button key={item.name} variant="outline" onClick={() => onPanel({ mode: 'builtin', ...item })}>{item.name}</Button>)}
      {entries.map(entry => <Button key={entry.definition.key} variant="outline" onClick={() => onPanel({ mode: 'edit', entry })}>
        {t.edit} · {entry.definition.name}
      </Button>)}
    </div>}
    {panel.mode === 'builtin' && <><p>{t.readOnly}</p><TypePreview name={panel.name} fields={panel.fields} t={t} /></>}
    {(panel.mode === 'new' || panel.mode === 'edit') && <DefinitionForm key={panel.mode === 'new' ? 'new' : panel.entry.record.id}
      initial={panel.mode === 'edit' ? panel.entry.definition : undefined} t={t} accountId={accountId} onSaved={onSaved} />}
    {panel.mode === 'write' && <DocumentForm key={panel.entry.record.id} entry={panel.entry} records={records}
      accountId={accountId} t={t} onSaved={onSaved} />}
  </dialog>
}

export function CustomDocumentCard({ record, onEdit, lookups, locale }: {
  record: DocumentRecord; onEdit?: (field: Field) => void; lookups?: LookupValues; locale?: 'ko' | 'en' | 'ja'
}) {
  const custom = customDocumentDetails(record.fields)
  if (!custom) return null
  return <article className="document-card custom-document-card">
    <div className="document-view"><p className="document-kicker">{custom.definition.name}</p><h3>{documentTitle(record)}</h3>
      <dl>{custom.definition.fields.map(field => {
        if (field.type === 'lookup') return <div key={field.name}><dt>{field.name}<LookupSource field={field} /></dt>
          <dd><LookupValue result={lookups?.[field.name]} locale={locale} /></dd></div>
        const value = Object.hasOwn(custom.values, field.name) ? custom.values[field.name] : undefined
        return <div key={field.name}><dt>{onEdit ? <button type="button" className="revision-field"
          onClick={() => onEdit(field)}>{field.name}</button> : field.name}</dt>
          <dd>{Array.isArray(value) ? value.join(' · ') : String(value ?? '—')}</dd></div>
      })}</dl>
    </div>
  </article>
}
