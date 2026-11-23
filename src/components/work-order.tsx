import { Braces, ClipboardList, FileCheck, FileText, MessageCircleQuestion } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { splitList } from '../core/codec'
import type { DocumentRecord } from '../core/store'
import { projectSchema, validate, workOrderSchema, type Candidates, type FieldIssue } from '../core/validator'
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
  },
  ko: {
    resolve: '작업지시 완성', confirm: '확정', retry: '저장 다시 시도',
    saving: '이 기기에 저장 중…', saveError: '이 기기에 저장하지 못했습니다.',
    readError: '최근 문서를 불러오지 못했습니다.',
    local: '문서는 이 브라우저에 저장됩니다. 사이트 데이터를 지우면 문서도 삭제됩니다.',
    required: '필수 값이 누락되었습니다.', type: '값의 타입이 올바르지 않습니다.',
    status: '허용된 상태를 선택하세요.', word: '40자 이내의 구를 입력하세요.',
    date: '올바른 날짜를 입력하세요.', list: '항목을 쉼표로 구분하세요.',
  },
  ja: {
    resolve: '作業指示を完成', confirm: '確定', retry: '保存を再試行',
    saving: 'この端末に保存中…', saveError: 'この端末に保存できませんでした。',
    readError: '最近の文書を読み込めませんでした。',
    local: '文書はこのブラウザーに保存されます。サイトデータを消去すると文書も削除されます。',
    required: '必須項目が未入力です。', type: '値の形式が正しくありません。',
    status: '選択肢から状態を選んでください。', word: '40文字以内の短い句を入力してください。',
    date: '有効な日付を入力してください。', list: '項目はコンマで区切ってください。',
  },
}

export const workOrderLabels = labels
type Labels = (typeof labels)[keyof typeof labels]

export function WorkOrderQuestions({ issues, onAnswer, t }: {
  issues: FieldIssue[]
  onAnswer: (name: string, value: unknown) => void
  t: Labels
}) {
  const id = useId()
  const { field } = issues[0]
  return (
    <section className="ask-card" aria-labelledby={id}>
      <div className="ask-heading">
        <MessageCircleQuestion aria-hidden="true" />
        <h3 id={id}>{t.resolve}</h3>
      </div>
      <ol className="work-issues" aria-live="polite">
        {issues.map(({ field, code }) => (
          <li key={field.name} data-field={field.name} data-error={code}>
            <strong>{field.name}</strong> — {t[code]}
          </li>
        ))}
      </ol>
      <AnswerForm key={field.name} field={field} t={t} onAnswer={onAnswer} />
    </section>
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
  const hint = field.type === 'date' ? t.date : field.type === 'list' ? t.list : undefined
  const description = error ? id + '-error' : hint ? id + '-hint' : undefined
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
  }, [])
  return (
    <form ref={formRef} className="work-answer" aria-labelledby={id + '-label'} onSubmit={event => {
      event.preventDefault()
      const raw = String(new FormData(event.currentTarget).get(field.name) ?? '').trim()
      const value = field.type === 'list' ? splitList(raw) : raw
      const [issue] = validate([field], { [field.name]: value })
      if (issue) {
        setError(t[issue.code])
        event.currentTarget.querySelector('input')?.focus()
        return
      }
      onAnswer(field.name, value)
    }}>
      {field.type === 'status' ? (
        <fieldset>
          <legend id={id + '-label'}>{field.name}</legend>
          <div className="ask-options">
            {field.values?.map(value => (
              <Button key={value} type="button" variant="outline" onClick={() => onAnswer(field.name, value)}>
                {value}
              </Button>
            ))}
          </div>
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

export function StoredDocumentCard({ record, t, onViewChange }: {
  record: DocumentRecord
  t: { workOrder: string; projectOverview: string; documentView: string; dataView: string; passed: string }
  onViewChange?: (dataView: boolean) => void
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
  const schema = isProject ? projectSchema : workOrderSchema
  const typeLabel = isProject ? t.projectOverview : t.workOrder
  const title = String(isProject ? fields.이름 : fields.제목)
  const Icon = isProject ? FileText : ClipboardList
  return (
    <article className={`document-card ${isProject ? 'saved-project-overview' : 'saved-work-order'}`} aria-labelledby={id}>
      <header className="doc-header">
        <div className="doc-type">
          <span><Icon aria-hidden="true" /></span>
          <div><p>{typeLabel}</p><code>{record.id} · v{schema.type_version}</code></div>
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
        {dataView ? (
          <table className="work-data" aria-labelledby={id} lang="ko">
            <tbody>
              {schema.fields.map(({ name }) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{Array.isArray(fields[name]) ? fields[name].join(', ') : String(fields[name] ?? '—')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : isProject ? <ProjectOverview fields={fields} /> : (
          <p className="work-letter" lang="ko">{`${fields.담당} 담당자님

아래 작업의 진행 상황을 공유합니다.

- 제목: ${fields.제목}
- 기한: ${fields.기한}
- 상태: ${fields.상태}

확인 부탁드립니다.`}</p>
        )}
      </div>
    </article>
  )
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
      <p className="work-letter">{`타겟: ${(fields.타겟 as string[]).join(', ')}
현재 단계: ${fields.현재단계} · 공개 범위: ${fields.공개범위}
갱신일: ${fields.갱신일}`}</p>
    </div>
  )
}
