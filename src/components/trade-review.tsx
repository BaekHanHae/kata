import { useId, useState, type FormEvent } from 'react'
import { Button } from './ui/button'
import {
  draftReviewFields, mergeEvidence, prepareReview, provenance, stable, taxIssue, tradeValues, validBook,
  type AmountReentry, type Candidate, type EvidenceBook, type Review, type ReviewIssue,
} from '../core/trade-review'
import type { Candidates } from '../core/validator'

const copy = {
  ko: { title: '값 확인', pending: '미확인', unknown: '미상', confirm: '검토한 값 확정', individual: '개별 확인', moneyCheck: '별도로 대조한 금액과 일치함을 확인',
    reenter: '별도로 대조한 금액 재입력 (엔, 쉼표 없이)',
    evidence: '추가 근거 (JSON)', invalid: '근거 JSON 형식을 확인하세요.', incomplete: '미확인 칸의 근거와 확인 표시를 점검하세요.',
    preview: '확정할 문서 값', sources: '값 출처', roots: '근거 원천', unknownRoot: '원천 미상' },
  en: { title: 'Review values', pending: 'Unconfirmed', unknown: 'Unknown', confirm: 'Confirm reviewed values', individual: 'Confirm individually', moneyCheck: 'Confirm this matches an independently checked amount',
    reenter: 'Re-enter the independently checked amount (JPY, no commas)',
    evidence: 'Additional evidence (JSON)', invalid: 'Check the evidence JSON format.', incomplete: 'Check the evidence and review selection for unconfirmed fields.',
    preview: 'Document values to confirm', sources: 'Value sources', roots: 'Evidence roots', unknownRoot: 'Unknown root' },
  ja: { title: '値を確認', pending: '未確認', unknown: '不明', confirm: '確認した値を確定', individual: '個別に確認', moneyCheck: '別途照合した金額との一致を確認',
    reenter: '別途照合した金額を再入力（円、カンマなし）',
    evidence: '追加の根拠（JSON）', invalid: '根拠のJSON形式を確認してください。', incomplete: '未確認の欄の根拠と確認欄を確認してください。',
    preview: '確定する文書の値', sources: '値の出典', roots: '根拠の原点', unknownRoot: '原点不明' },
}
type Locale = keyof typeof copy
const fmt = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value)
const amountFields = ['소계', '합계'] as const

export function TradeReviewForm({ type, fields, candidate, previous, locale, busy,
  actor = 'guest', cellDraft, serverIssues = [], onConfirm }: {
  type: string; fields: Candidates; candidate: Candidate; previous?: Review; locale: Locale; busy?: boolean
  actor?: string; cellDraft?: boolean; serverIssues?: ReviewIssue[]
  onConfirm: (additional: EvidenceBook, selected: string[], individual: string[], reentered: AmountReentry) => void
}) {
  const t = copy[locale]
  const [additional, setAdditional] = useState<EvidenceBook>({})
  const [error, setError] = useState('')
  const [issues, setIssues] = useState<ReviewIssue[]>([])
  const id = useId()
  const reviewedFields = cellDraft ? draftReviewFields(type, fields, candidate) : fields
  const values = tradeValues(type, reviewedFields)
  const all = provenance(values, mergeEvidence(candidate.evidence, additional))
  const selected = all.filter(row => stable(previous?.fields[row.field]?.value) !== stable(row.value)).map(row => row.field)
  const blocked = new Map([...issues, ...serverIssues].map(({ field, code }) => [field, code]))
  const rows = all.filter(row => selected.includes(row.field) || blocked.has(row.field))

  function readEvidence(raw: string): EvidenceBook | undefined {
    try {
      const value: unknown = raw.trim() ? JSON.parse(raw) : {}
      if (validBook(value)) return value
    } catch { /* The form displays the validation error. */ }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const next = readEvidence(String(data.get('evidence') ?? ''))
    if (!next) { setIssues([]); setError(t.invalid); return }
    setAdditional(next)
    const individual = data.getAll('individual').map(String)
    const reentered: AmountReentry = {}
    for (const field of amountFields) {
      const amount = String(data.get('reentry-' + field) ?? '').trim()
      if (amount) reentered[field] = amount
    }
    const taxProblem = cellDraft && taxIssue(type, reviewedFields)
    const problems = taxProblem ? [{ field: '소비세', code: taxProblem }]
      : prepareReview(type, reviewedFields, { ...candidate, evidence: mergeEvidence(candidate.evidence, next) },
        selected, individual, actor, new Date().toISOString(), 'preview', previous, reentered).issues
    setIssues(problems)
    if (problems.length) {
      setError('')
      return
    }
    setError('')
    onConfirm(next, selected, individual, reentered)
  }

  return <form onSubmit={submit}>
    <fieldset disabled={busy}>
      <legend>{t.title}</legend>
      {candidate.conversion && <p>{candidate.conversion.file} · {candidate.conversion.converter} {candidate.conversion.version}</p>}
      <details open={!rows.length}>
        <summary>{t.preview}</summary>
        <dl>{Object.entries(fields).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{fmt(value)}</dd></div>)}</dl>
      </details>
      {blocked.size > 0 && <p role="alert">{t.incomplete} {[...blocked].map(([field, code]) => field + ' (' + code + ')').join(', ')}</p>}
      {rows.length > 0 && <ul>{rows.map((row, index) => <li key={row.field}>
        <strong>{row.field}</strong> · {row.value === null ? t.unknown : fmt(row.value)}
        {blocked.has(row.field) && <span id={id + '-issue-' + index}> · {t.pending} ({blocked.get(row.field)})</span>}
        {row.claims.length > 0 && <ul>{row.claims.map(({ item, observations, issue }, index) =>
          <li key={item.id + index}>{fmt(item.value)} · {item.source.original} · {item.source.position}
            {' · '}{t.roots} {observations.map(root => [root.id, root.controller, root.path].join(' / ')).join(', ') || t.unknownRoot}
            {issue && ' · ' + issue}</li>)}</ul>}
        <label><input type="checkbox" name="individual" value={row.field}
          aria-describedby={blocked.has(row.field) ? id + '-issue-' + index : undefined} />
          {' '}{row.field === '소계' || row.field === '합계' ? t.moneyCheck : t.individual}</label>
        {cellDraft && (row.field === '소계' || row.field === '합계') && <label>
          {row.field} · {t.reenter}{' '}
          <input name={'reentry-' + row.field} inputMode="decimal" maxLength={64}
            aria-invalid={blocked.has(row.field)}
            aria-describedby={blocked.has(row.field) ? id + '-issue-' + index : undefined} />
        </label>}
      </li>)}</ul>}
      {rows.length > 0 && <label>{t.evidence}<textarea name="evidence" rows={3}
        aria-invalid={!!error} aria-describedby={error ? id + '-evidence-error' : undefined} /></label>}
      <Button type="submit">{t.confirm}</Button>
    </fieldset>
    {error && <p id={id + '-evidence-error'} role="alert">{error}</p>}
  </form>
}

export function SavedTradeSources({ type, fields, review, locale }: {
  type: string; fields: Candidates; review?: Review; locale: Locale
}) {
  const t = copy[locale]
  const values = tradeValues(type, fields)
  if (!Object.keys(values).length) return null
  const rows = provenance(values, Object.fromEntries(Object.entries(review?.fields ?? {}).map(([field, item]) =>
    [field, item.evidence])))
  return <details>
    <summary>{t.sources}</summary>
    {review?.conversion && <p>{review.conversion.file} · {review.conversion.hash} · {review.conversion.converter} {review.conversion.version}
      {' · '}{review.conversion.attempt}{review.conversion.firstFailure && ' · ' + review.conversion.firstFailure}</p>}
    {review && <p>{review.approved.actor} · {review.approved.at} · {review.version}
      {review.submitted && ' · ' + review.submitted.name + ' · ' + review.submitted.tokenId}</p>}
    <dl>{Object.entries(values).map(([key, value]) => {
      const entry = review?.fields[key]
      const row = rows.find(item => item.field === key)
      return <div key={key}><dt>{key} · {value === null ? t.unknown : fmt(value)}</dt><dd>
        {entry ? <><p>{entry.by} · {entry.at}</p><ul>{entry.evidence.map(({ id, value, source }) => <li key={id}>
          {fmt(value)} · {source.kind} · {source.original} · {source.version} · {source.position} · {source.actor.id} · {source.observedAt} · {source.recordedAt}
          {source.inputs && ' · ' + source.inputs.join(', ')}
          {row?.claims.find(claim => claim.item.id === id)?.observations.map(root =>
            ' · ' + [root.id, root.controller, root.path].join(' / '))}
        </li>)}</ul></> : t.unknown}
      </dd></div>
    })}</dl>
  </details>
}
