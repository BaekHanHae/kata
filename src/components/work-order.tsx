import { lookupFields, type LookupValues } from '../core/document-lookups'
import { LookupSource, LookupValue } from './document-lookups'
import { tradeValues } from '../core/trade-review'
import { Braces, Calculator, ClipboardList, FileCheck, FileText, MessageCircleQuestion, Receipt } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { splitList } from '../core/codec'
import { documentAmounts as amounts, documentTitle, formatYen as yen, localDate, projectSummary, tradeLetter, workOrderLetter } from '../core/document-search'
import { parseEstimateItems } from '../core/estimate-codec'
import type { DocumentRecord } from '../core/store'
import { estimateSchema, invoiceSchema, projectSchema, validate, workOrderSchema, type Candidates, type DraftType, type EstimateItem, type Field, type FieldIssue } from '../core/validator'
import { Button } from './ui/button'

const labels = {
  en: {
    resolve: 'Complete work order', confirm: 'Confirm', retry: 'Retry save',
    saving: 'Saving to this device…', saveError: 'Could not save to this device.',
    readError: 'Could not load recent documents.',
    local: 'Documents stay in this browser. Clearing site data removes them.',
    required: 'Required field is missing.', type: 'Invalid value for this field.',
    status: 'Choose an allowed status.', word: 'Enter a phrase of at most 40 characters.',
    date: 'Enter a valid date.', list: 'Separate entries with commas.',
    resolveEstimate: 'Complete estimate', items: 'Enter items like 디자인 1식 120000원, 코딩 1식 80000원x2.',
    resolveInvoice: 'Complete invoice', reference: 'The referenced estimate is no longer available.',
    noEstimates: 'There are no saved estimates. Save an estimate before continuing.', cancelDraft: 'Discard draft',
    item: 'Item', format: 'Use an item name and a price ending in 원.', 품목: 'Use an item name of 1–40 characters.',
    단가: 'Enter a whole unit price. Discounts can be negative.', 수량: 'Enter a quantity greater than zero.',
  },
  ko: {
    resolve: '작업지시 완성', confirm: '확정', retry: '저장 다시 시도',
    saving: '이 기기에 저장 중…', saveError: '이 기기에 저장하지 못했습니다.',
    readError: '최근 문서를 불러오지 못했습니다.',
    local: '문서는 이 브라우저에 저장됩니다. 사이트 데이터를 지우면 문서도 삭제됩니다.',
    required: '필수 값이 누락되었습니다.', type: '값의 타입이 올바르지 않습니다.',
    status: '허용된 상태를 선택하세요.', word: '40자 이내의 구를 입력하세요.',
    date: '올바른 날짜를 입력하세요.', list: '항목을 쉼표로 구분하세요.',
    resolveEstimate: '견적서 완성', items: '디자인 1식 120000원, 코딩 1식 80000원x2처럼 입력하세요.',
    resolveInvoice: '청구서 완성', reference: '근거견적을 찾을 수 없습니다.',
    noEstimates: '저장된 견적서가 없습니다. 먼저 견적서를 저장하세요.', cancelDraft: '작성 중단',
    item: '항목', format: '품목과 원으로 끝나는 단가를 입력하세요.', 품목: '품목은 1~40자로 입력하세요.',
    단가: '단가는 정수로 입력하세요. 할인에는 음수를 쓸 수 있습니다.', 수량: '수량은 0보다 큰 수로 입력하세요.',
  },
  ja: {
    resolve: '作業指示を完成', confirm: '確定', retry: '保存を再試行',
    saving: 'この端末に保存中…', saveError: 'この端末に保存できませんでした。',
    readError: '最近の文書を読み込めませんでした。',
    local: '文書はこのブラウザーに保存されます。サイトデータを消去すると文書も削除されます。',
    required: '必須項目が未入力です。', type: '値の形式が正しくありません。',
    status: '選択肢から状態を選んでください。', word: '40文字以内の短い句を入力してください。',
    date: '有効な日付を入力してください。', list: '項目はコンマで区切ってください。',
    resolveEstimate: '見積書を完成', items: '디자인 1식 120000원, 코딩 1식 80000원x2 の形式で入力してください。',
    resolveInvoice: '請求書を完成', reference: '参照先の見積書が見つかりません。',
    noEstimates: '保存済みの見積書がありません。先に見積書を保存してください。', cancelDraft: '作成を中止',
    item: '明細', format: '品目と末尾に 원 を付けた単価を入力してください。', 품목: '品目は1〜40文字で入力してください。',
    단가: '単価は整数で入力してください。値引きには負の値を使用できます。', 수량: '数量は0より大きい数で入力してください。',
  },
}

export const workOrderLabels = labels
type Labels = (typeof labels)[keyof typeof labels]

function issueText(issue: FieldIssue, t: Labels) {
  return issue.items?.map(({ index, part }) => `${t.item} ${index + 1}: ${t[part]}`).join(' ') ?? (issue.code === 'read-only' ? t.type : t[issue.code])
}

export function WorkOrderQuestions({ issues, onAnswer, t, draftType, estimates, onEstimate, onCancel }: {
  issues: FieldIssue[]
  onAnswer: (name: string, value: unknown) => void
  t: Labels
  draftType: DraftType
  estimates: DocumentRecord[]
  onEstimate: (estimate: DocumentRecord) => void
  onCancel: () => void
}) {
  const id = useId()
  const { field } = issues[0]
  return (
    <section className="ask-card" aria-labelledby={id}>
      <div className="ask-heading">
        <MessageCircleQuestion aria-hidden="true" />
        <h3 id={id}>{draftType === 'invoice' ? t.resolveInvoice : draftType === 'estimate' ? t.resolveEstimate : t.resolve}</h3>
      </div>
      <ol className="work-issues" aria-live="polite">
        {issues.map(issue => (
          <li key={issue.field.name} data-field={issue.field.name} data-error={issue.code}>
            <strong>{issue.field.name}</strong> — {issueText(issue, t)}
          </li>
        ))}
      </ol>
      {draftType === 'invoice' && field.type === 'ref' ? (
        <EstimateChoices estimates={estimates} onSelect={onEstimate} onCancel={onCancel} t={t} />
      ) : <AnswerForm key={field.name} field={field} t={t} onAnswer={onAnswer} />}
    </section>
  )
}

function EstimateChoices({ estimates, onSelect, onCancel, t }: {
  estimates: DocumentRecord[]
  onSelect: (estimate: DocumentRecord) => void
  onCancel: () => void
  t: Labels
}) {
  const group = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    group.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [])
  return (
    <fieldset ref={group} className="estimate-choices">
      <legend lang="ko">근거견적</legend>
      {estimates.length ? (
        <ul>{estimates.map(estimate => (
          <li key={estimate.id}>
            <Button type="button" variant="outline" onClick={() => onSelect(estimate)}>
              <span lang="ko">{estimateLabel(estimate)} · {yen.format(amounts(estimate.fields.항목 as EstimateItem[]).total)}</span>
            </Button>
          </li>
        ))}</ul>
      ) : <p role="status">{t.noEstimates}</p>}
      <Button type="button" variant="ghost" onClick={onCancel}>{t.cancelDraft}</Button>
    </fieldset>
  )
}

function AnswerForm({ field, t, onAnswer }: {
  field: FieldIssue['field']
  t: Labels
  onAnswer: (name: string, value: unknown) => void
}) {
  const id = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const [error, setError] = useState<string>()
  const hint = field.type === 'date' ? t.date : field.type === 'list' ? t.list : field.type === 'items' ? t.items : undefined
  const description = [hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ') || undefined
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
  }, [])
  return (
    <form ref={formRef} className="work-answer" aria-labelledby={id + '-label'} onSubmit={event => {
      event.preventDefault()
      const raw = String(new FormData(event.currentTarget).get(field.name) ?? '').trim()
      const value = field.type === 'list' ? splitList(raw) : field.type === 'items' ? parseEstimateItems(raw) : raw
      const [issue] = validate([field], { [field.name]: value })
      if (issue) {
        setError(issueText(issue, t))
        event.currentTarget.querySelector('input')?.focus()
        return
      }
      onAnswer(field.name, value)
    }}>
      {field.type === 'status' ? (
        <fieldset>
          <legend id={id + '-label'}>{field.name}</legend>
          <ChoiceButtons choices={field.values?.map(value => ({ value, label: value })) ?? []}
            onSelect={value => onAnswer(field.name, value)} />
        </fieldset>
      ) : (
        <>
          <label id={id + '-label'} htmlFor={id}>{field.name}</label>
          {hint && <p id={id + '-hint'}>{hint}</p>}
          <div className="work-answer-controls">
            <input id={id} name={field.name} type={field.type === 'date' ? 'date' : 'text'}
              required={field.required} aria-invalid={!!error} aria-describedby={description}
              onChange={() => setError(undefined)} />
            <Button type="submit">{t.confirm}</Button>
          </div>
          {error && <p id={id + '-error'} role="status">{error}</p>}
        </>
      )}
    </form>
  )
}

export function ChoiceButtons({ choices, onSelect }: {
  choices: { value: string; label: string }[]
  onSelect: (value: string) => void
}) {
  return <div className="ask-options">
    {choices.map(({ value, label }) => <Button key={value} type="button" variant="outline" onClick={() => onSelect(value)}>
      {label}
    </Button>)}
  </div>
}

export function StoredDocumentCard({ record, t, onViewChange, estimate, onEdit, lookups, locale }: {
  record: DocumentRecord
  estimate?: DocumentRecord
  lookups?: LookupValues
  locale?: 'ko' | 'en' | 'ja'
  t: { workOrder: string; projectOverview: string; estimate: string; invoice: string; documentView: string; dataView: string; passed: string; calculated: string; computedValue: string; expired: string; overdue: string; missingReference: string }
  onViewChange?: (dataView: boolean) => void
  onEdit?: (field: Field) => void
}) {
  const [dataView, setDataView] = useState(false)
  const changeView = (next: boolean) => {
    if (next === dataView) return
    setDataView(next)
    onViewChange?.(next)
  }
  const id = useId()
  const { fields } = record
  const isProject = record.type === projectSchema.type_name
  const isEstimate = record.type === estimateSchema.type_name
  const isInvoice = record.type === invoiceSchema.type_name
  const hasAmounts = isEstimate || isInvoice
  const schema = isProject ? projectSchema : isEstimate ? estimateSchema : isInvoice ? invoiceSchema : workOrderSchema
  const lookupRows = lookupFields(record).fields.map(field => <tr key={field.name}>
    <th scope="row">{field.name}<LookupSource field={field} /></th>
    <td><LookupValue result={lookups?.[field.name]} locale={locale} /></td>
  </tr>)
  const typeLabel = isProject ? t.projectOverview : isEstimate ? t.estimate : isInvoice ? t.invoice : t.workOrder
  const title = documentTitle(record)
  const Icon = isProject ? FileText : isEstimate ? Calculator : isInvoice ? Receipt : ClipboardList
  const { lines, total } = amounts(hasAmounts ? fields.항목 as EstimateItem[] : [])
  const values = tradeValues(record.type, fields)
  const gross = typeof values.합계 === 'string' ? values.합계 : undefined
  const subtotalLabel = '소계'
  const expired = isEstimate && fields.상태 !== '승인' && String(fields.유효기한) < localDate()
  const overdue = isInvoice && fields.상태 !== '입금완료' && fields.상태 !== '취소' && String(fields.입금기한) < localDate()
  const referenceLabel = estimate ? estimateLabel(estimate) : t.missingReference
  const letter = hasAmounts ? tradeLetter(title, fields, isInvoice, referenceLabel) : undefined
  return (
    <article className={`document-card ${isProject ? 'saved-project-overview' : isEstimate ? 'saved-estimate' : isInvoice ? 'saved-invoice' : 'saved-work-order'}`} aria-labelledby={id}>
      <header className="doc-header">
        <div className="doc-type">
          <span><Icon aria-hidden="true" /></span>
          <div><p>{typeLabel}</p><code>{record.id} · v{record.typeVersion ?? (hasAmounts && !record.review ? 1 : schema.type_version)}</code></div>
        </div>
        <div className="view-switch" role="group" aria-label={typeLabel}>
          <button type="button" aria-label={t.documentView} aria-pressed={!dataView} onClick={() => changeView(false)}>
            <FileText aria-hidden="true" /><span>{t.documentView}</span>
          </button>
          <button type="button" aria-label={t.dataView} aria-pressed={dataView} onClick={() => changeView(true)}>
            <Braces aria-hidden="true" /><span>{t.dataView}</span>
          </button>
        </div>
      </header>
      <div className="document-view">
        <div className="doc-title-row">
          <h3 id={id}>{title}{isProject && !dataView && ` — ${fields.한줄정의}`}</h3>
          <span className="status-stamp"><FileCheck aria-hidden="true" />{t.passed}</span>
        </div>
        {expired && <p className="estimate-expired">{t.expired}</p>}
        {overdue && <p className="invoice-overdue">{t.overdue}</p>}
        {dataView ? (
          <table className="work-data" aria-labelledby={id} lang="ko">
            <tbody>
              {schema.fields.map(({ name }) => (
                <tr key={name}>
                  <th scope="row">{onEdit && name !== '소비세' ? <button type="button" className="revision-field" onClick={() =>
                    onEdit(schema.fields.find(field => field.name === name)!)}>{name}</button> : name}</th>
                  <td>{hasAmounts && name === '항목' ? (
                    <ul>{lines.map((line, index) => <li key={index}>{line.품목}: {yen.format(line.단가)} × {line.수량}</li>)}</ul>
                  ) : isInvoice && name === '근거견적' ? referenceLabel
                    : Array.isArray(fields[name]) ? fields[name].join(', ') : String(fields[name] ?? '—')}</td>
                </tr>
              ))}
              {lookupRows}
            </tbody>
            {hasAmounts && <tfoot><tr><th scope="row">{subtotalLabel} <span className="calculate-badge">{t.computedValue}</span></th>
              <td>{yen.format(total)}</td></tr>
              {gross !== undefined && <tr><th scope="row">합계</th><td>{yen.format(gross)}</td></tr>}</tfoot>}
          </table>
        ) : letter ? (
          <div className="work-letter estimate-letter" lang="ko">
            <p>{letter.salutation}</p>
            <p>{letter.introduction}</p>
            <ul>{lines.map((line, index) => (
              <li key={index}>{line.품목}: {yen.format(line.단가)} × {line.수량} = {yen.format(line.subtotal)}</li>
            ))}</ul>
            <p>{subtotalLabel}: <strong>{yen.format(total)}</strong> <span className="calculate-badge">{t.calculated}</span></p>
            {gross !== undefined && <p>소비세 {yen.format(Number(values.소비세))} · 합계 <strong>{yen.format(gross)}</strong></p>}
            <p>{letter.details}</p>
          </div>
        ) : isProject ? <ProjectOverview fields={fields} /> : (
          <p className="work-letter" lang="ko">{workOrderLetter(fields)}</p>
        )}
        {!dataView && lookupRows.length > 0 && <table className="work-data" aria-labelledby={id}><tbody>{lookupRows}</tbody></table>}
        {!dataView && onEdit && <div className="revision-field-list">{schema.fields.filter(field => field.name !== '소비세').map(field =>
          <Button key={field.name} type="button" variant="outline" onClick={() => onEdit(field)}>{field.name}</Button>)}</div>}
      </div>
    </article>
  )
}

function estimateLabel(estimate: DocumentRecord) {
  return `${estimate.fields.건명} · ${estimate.fields.거래처}`
}

function ProjectOverview({ fields }: { fields: Candidates }) {
  const sections = [
    { title: '핵심 개념', items: fields.핵심개념 as string[] },
    { title: '계획', items: fields.계획 as string[] },
    { title: '미결 사항', items: fields.미결사항 as string[] | undefined },
  ]
  return (
    <div className="project-overview" lang="ko">
      <p>{String(fields.모토)}</p>
      {sections.map(({ title, items }) => items?.length ? (
        <section key={title}>
          <h4>{title}</h4>
          <ul role="list">
            {items.map((item, index) => <li key={index}><span aria-hidden="true">- </span>{item}</li>)}
          </ul>
        </section>
      ) : null)}
      <p className="work-letter">{projectSummary(fields)}</p>
    </div>
  )
}
