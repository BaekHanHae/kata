import { apps } from '../core/app-scope'
import { isLossless } from '../core/codec-contract'
import type { CodecDraftReview } from '../core/codec-review'
import { tradeValues } from '../core/trade-review'
import { TradeReviewForm } from './trade-review'
import type { AmountReentry, EvidenceBook, ReviewIssue } from '../core/trade-review'
import type { ImportFailure } from '../../server/cell-drafts'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { confirmGuestCodecDraft, listGuestCodecDrafts, submitGuestCodecDraft } from '../core/store'
import { CellManagementError, manageCell } from '../core/cell-management'
import type { CellDraft } from '../../server/cell-drafts'
import { Button } from './ui/button'

const labels = {
  en: {
    scope: 'Token scope', general: 'General cell token',
    tokens: 'Cell tokens', tokenName: 'Token name', issue: 'Create token', revoke: 'Revoke token', revoked: 'Revoked',
    oneTime: 'Copy this token now. It is shown only once.', copy: 'Copy token', hide: 'Hide token', copied: 'Token copied.',
    lastUsed: 'Last used', never: 'Never', inbox: 'Draft inbox', refresh: 'Refresh drafts', close: 'Close',
    source: 'Submitted by', confirm: 'Confirm draft', discard: 'Discard draft', empty: 'No pending drafts.',
    failed: 'Could not complete the request.',
  },
  ko: {
    scope: '토큰 범위', general: '일반 셀 토큰',
    tokens: '셀 토큰', tokenName: '토큰 이름', issue: '토큰 발급', revoke: '토큰 폐기', revoked: '폐기됨',
    oneTime: '토큰은 한 번만 표시됩니다. 지금 복사하세요.', copy: '토큰 복사', hide: '토큰 숨기기', copied: '토큰을 복사했습니다.',
    lastUsed: '마지막 사용', never: '사용한 적 없음', inbox: '초안함', refresh: '초안 새로고침', close: '닫기',
    source: '제출 토큰', confirm: '초안 확정', discard: '초안 버리기', empty: '대기 중인 초안이 없습니다.',
    failed: '요청을 완료하지 못했습니다.',
  },
  ja: {
    scope: 'トークンの範囲', general: '通常のセルトークン',
    tokens: 'セルトークン', tokenName: 'トークン名', issue: 'トークンを発行', revoke: 'トークンを失効', revoked: '失効済み',
    oneTime: 'トークンは一度だけ表示されます。今すぐコピーしてください。', copy: 'トークンをコピー', hide: 'トークンを隠す', copied: 'トークンをコピーしました。',
    lastUsed: '最終利用', never: '未使用', inbox: '下書き一覧', refresh: '下書きを更新', close: '閉じる',
    source: '送信トークン', confirm: '下書きを確定', discard: '下書きを破棄', empty: '保留中の下書きはありません。',
    failed: 'リクエストを完了できませんでした。',
  },
}

type Locale = keyof typeof labels
type Token = { appId: string | null; id: string; name: string; fingerprint: string; lastUsedAt: string | null; revokedAt: string | null }
const reason = (error: unknown) => error instanceof Error ? error.message : ''

export function CellTokens({ accountId, locale }: { accountId: string; locale: Locale }) {
  const t = labels[locale]
  const id = useId()
  const [tokens, setTokens] = useState<Token[]>([])
  const [newToken, setNewToken] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const refresh = async () => setTokens((await manageCell<{ tokens: Token[] }>(accountId, 'tokens')).tokens)
  useEffect(() => {
    void refresh().catch(error => setError(reason(error) || t.failed))
  }, [accountId])

  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const name = data.get('name')
    const appId = data.get('appId') || undefined
    setError('')
    setCopied(false)
    setBusy(true)
    try {
      const { token } = await manageCell<{ token: string }>(accountId, 'tokens', 'POST', { name, appId })
      setNewToken(token)
      form.reset()
      await refresh()
    } catch (error) {
      setError(reason(error) || t.failed)
    } finally { setBusy(false) }
  }

  async function revoke(id: string) {
    setError('')
    setNewToken('')
    setBusy(true)
    try {
      await manageCell(accountId, 'tokens', 'DELETE', { id })
      await refresh()
    } catch (error) {
      setError(reason(error) || t.failed)
    } finally { setBusy(false) }
  }

  return <section className="account-settings cell-tokens" aria-labelledby={id}>
    <h3 id={id}>{t.tokens}</h3>
    <form className="account-form" onSubmit={issue}>
      <label htmlFor={id + '-scope'}>{t.scope}</label>
      <select id={id + '-scope'} name="appId" disabled={busy}>
        <option value="">{t.general}</option>
        {[...apps.values()].map(app => <option key={app.appId} value={app.appId}>
          {app.name ? app.name + ' · ' : ''}{app.appId}
        </option>)}
      </select>
      <label htmlFor={id + '-name'}>{t.tokenName}</label>
      <input id={id + '-name'} name="name" maxLength={80} required />
      <Button type="submit" disabled={busy}>{t.issue}</Button>
    </form>
    {newToken && <div className="one-time-token">
      <p>{t.oneTime}</p><code>{newToken}</code>
      <div className="cell-actions">
        <Button type="button" variant="outline" onClick={async () => {
          try { await navigator.clipboard.writeText(newToken); setCopied(true) }
          catch { setError(t.failed) }
        }}>{t.copy}</Button>
        <Button type="button" variant="ghost" onClick={() => { setNewToken(''); setCopied(false) }}>{t.hide}</Button>
      </div>
      {copied && <p role="status">{t.copied}</p>}
    </div>}
    <ul className="session-list">{tokens.map(token => <li key={token.id}>
      <strong>{token.name}</strong>
      <span>{token.appId ?? t.general}</span>
      <code>{token.fingerprint}</code>
      <span>{t.lastUsed} {token.lastUsedAt ? new Date(token.lastUsedAt).toLocaleString(locale) : t.never}</span>
      {token.revokedAt ? <span>{t.revoked}</span> : <Button type="button" variant="outline" disabled={busy}
        onClick={() => revoke(token.id)}>{t.revoke}</Button>}
    </li>)}</ul>
    {error && <p role="alert">{error}</p>}
  </section>
}

export function CodecLossDetails({ codec, locale }: { codec: CodecDraftReview; locale: Locale }) {
  const t = {
    ko: { title: '변환 손실 보고서', reviewed: '조사 영역', unknown: '미조사 영역', empty: '기록 없음',
      lossless: '조사 범위에서 무손실', entries: '손실 항목', severity: '판정', position: '원본 위치',
      field: '대상 칸', effect: '영향', action: '조치', info: '참고', review: '추가 대조', block: '확정 차단' },
    en: { title: 'Conversion loss report', reviewed: 'Assessed', unknown: 'Unassessed', empty: 'None recorded',
      lossless: 'Lossless within the assessed scope', entries: 'Loss entries', severity: 'Severity', position: 'Source location',
      field: 'Target field', effect: 'Effect', action: 'Action', info: 'Information', review: 'Review required', block: 'Confirmation blocked' },
    ja: { title: '変換損失レポート', reviewed: '調査済み', unknown: '未調査', empty: '記録なし',
      lossless: '調査範囲内で損失なし', entries: '損失項目', severity: '判定', position: '原本の位置',
      field: '対象項目', effect: '影響', action: '対応', info: '参考', review: '追加照合', block: '確定不可' },
  }[locale]
  const caption = useId()
  const { report } = codec
  return <section>
    <h4>{t.title}</h4>
    <dl>
      <dt>{t.reviewed}</dt><dd>{report.coverage.checked.join(', ') || t.empty}</dd>
      <dt>{t.unknown}</dt><dd>{report.coverage.unassessed.join(', ') || t.empty}</dd>
    </dl>
    {isLossless(report) && <p>{t.lossless}</p>}
    {report.entries.length > 0 && <div className="draft-comparison-scroll" role="region" aria-labelledby={caption} tabIndex={0}>
      <table className="draft-source-values">
        <caption id={caption}>{t.entries}</caption>
        <thead><tr>{[t.severity, t.position, t.field, t.effect, t.action].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{report.entries.map((entry, index) => <tr key={index}>
          <td>{t[entry.severity]}</td>
          <td>{typeof entry.sourcePosition === 'string' ? entry.sourcePosition : entry.sourcePosition.reason}</td>
          <th scope="row">{entry.targetField ?? '—'}</th><td>{entry.effect}</td><td>{entry.action}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>
}

export function DraftSourceComparison({ draft, locale }: { draft: CellDraft; locale: Locale }) {
  const conversion = draft.candidate.conversion
  if (!conversion && !draft.codec) return null
  const t = {
    ko: ['원본 셀과 후보 대조', '칸', '원본 관측값', '후보값', '원본 위치'],
    en: ['Compare source cells and candidates', 'Field', 'Source value', 'Candidate', 'Source location'],
    ja: ['元のセルと候補を照合', '項目', '原本の観測値', '候補値', '原本の位置'],
  }[locale]
  const values = draft.codec ? { ...draft.fields, ...tradeValues(draft.type, draft.fields) } : tradeValues(draft.type, draft.fields)
  return <details>
    <summary>{t[0]}</summary>
    {conversion && <p>{conversion.file} · {conversion.converter} {conversion.version}</p>}
    <table className="draft-source-values">
      <thead><tr>{t.slice(1).map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{Object.entries(values).map(([field, value]) => {
        const location = conversion?.locations[field]
        const position = location && location.sheet + '!' + location.cells
        const observations = draft.candidate.evidence[field]?.filter(item => item.source.kind === 'file'
          && (!conversion || item.source.original === conversion.file && item.source.version === conversion.hash
            && item.source.position === position)) ?? []
        const observed = observations.map(item => typeof item.value === 'object' ? JSON.stringify(item.value) : String(item.value))
        const locations = observations.map(item => item.source.position)
        return <tr key={field}><th scope="row">{field}</th><td>{[...new Set(observed)].join(' / ') || '—'}</td>
          <td>{value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)}</td>
          <td>{position ?? ([...new Set(locations)].join(' / ') || '—')}</td></tr>
      })}</tbody>
    </table>
  </details>
}

export function DraftInbox({ accountId, locale, onConfirm }: {
  accountId?: string; locale: Locale; onConfirm: () => void
}) {
  const t = labels[locale]
  const dialog = useRef<HTMLDialogElement>(null)
  const refreshId = useRef(0)
  const mutating = useRef(false)
  const [drafts, setDrafts] = useState<CellDraft[]>()
  const [replaceDraft, setReplaceDraft] = useState<CellDraft>()
  const [failures, setFailures] = useState<ImportFailure[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [rejectedReview, setRejectedReview] = useState<{ id: string; version: string; issues: ReviewIssue[] }>()
  const id = useId()

  const refresh = useCallback(async (showError = false) => {
    if (mutating.current) return
    const revision = ++refreshId.current
    try {
      const result = accountId
        ? await manageCell<{ drafts: CellDraft[]; failures: ImportFailure[] }>(accountId, 'drafts')
        : { drafts: (await listGuestCodecDrafts()).map(draft => ({ ...draft, source: 'XLSX', created_at: '' })), failures: [] }
      if (revision === refreshId.current) {
        setDrafts(result.drafts)
        setFailures(result.failures)
        if (showError) setError('')
      }
    } catch (error) {
      if (showError && revision === refreshId.current) setError(reason(error) || labels[locale].failed)
    }
  }, [accountId, locale])

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => { if (!document.hidden && navigator.onLine) void refresh() }, 15_000)
    const online = () => { void refresh() }
    window.addEventListener('online', online)
    return () => {
      refreshId.current += 1
      window.clearInterval(timer)
      window.removeEventListener('online', online)
    }
  }, [refresh])

  async function act(draft: CellDraft, method: 'POST' | 'DELETE',
    evidence?: EvidenceBook, selected?: string[], individual?: string[], reentered?: AmountReentry) {
    if (mutating.current) return
    mutating.current = true
    refreshId.current += 1
    setBusy(true)
    setError('')
    setRejectedReview(undefined)
    try {
      if (accountId) {
        await manageCell(accountId, 'drafts', method, { id: draft.id,
          ...(method === 'POST' ? { version: draft.version, evidence, selected, individual, reentered } : {}) })
      } else if (draft.codec && method === 'POST') {
        await confirmGuestCodecDraft({ id: draft.id, type: draft.type, fields: draft.fields,
          candidate: draft.candidate, codec: draft.codec, version: draft.version }, evidence ?? {}, selected ?? [], individual ?? [])
      }
      setDrafts(current => current?.filter(item => item.id !== draft.id))
      if (method === 'POST') onConfirm()
    } catch (error) {
      if (error instanceof CellManagementError && error.issues.length) {
        setRejectedReview({ id: draft.id, version: draft.version, issues: error.issues })
      } else setError(reason(error) || t.failed)
    } finally {
      mutating.current = false
      setBusy(false)
      void refresh()
    }
  }

  const localImport = {
    ko: ['v2 견적 제안 JSON 열기', '선택한 초안 교체', '교체 취소'],
    en: ['Open v2 quotation proposal JSON', 'Replace this draft', 'Cancel replacement'],
    ja: ['v2 見積提案 JSON を開く', 'この下書きを差し替える', '差し替えを取り消す'],
  }[locale]

  async function importGuestDraft(file: File) {
    if (mutating.current) return
    mutating.current = true
    refreshId.current += 1
    setBusy(true)
    setError('')
    try {
      if (file.size > 128 * 1024) throw new Error('invalid-v2-envelope')
      await submitGuestCodecDraft(JSON.parse(await file.text()), replaceDraft && { id: replaceDraft.id, version: replaceDraft.version })
      setReplaceDraft(undefined)
    } catch (error) { setError(reason(error) || t.failed) }
    finally { mutating.current = false; setBusy(false); void refresh() }
  }

  return <>
    <Button type="button" variant="outline" aria-haspopup="dialog" onClick={() => {
      dialog.current?.showModal()
      void refresh(true)
    }}>{t.inbox}{drafts ? ` (${drafts.length})` : ''}</Button>
    <dialog ref={dialog} className="draft-inbox" aria-labelledby={id}>
      <header>
        <h2 id={id}>{t.inbox}</h2>
        <Button type="button" variant="ghost" autoFocus onClick={() => dialog.current?.close()}>{t.close}</Button>
      </header>
      <Button type="button" variant="outline" disabled={busy} onClick={() => refresh(true)}>{t.refresh}</Button>
      {!accountId && <div>
        <label>{localImport[0]} <input type="file" accept=".json,application/json" disabled={busy} onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void importGuestDraft(file)
        }} /></label>
        {replaceDraft && <Button type="button" variant="ghost" onClick={() => setReplaceDraft(undefined)}>{localImport[2]}</Button>}
      </div>}
      {error && <p role="alert">{error}</p>}
      {drafts?.length === 0 && <p>{t.empty}</p>}
      <ul className="draft-list">{drafts?.map(draft => <li key={draft.id}>
        <article>
          <h3>{String(draft.fields.건명 ?? draft.fields.제목 ?? draft.type)}</h3>
          <p>{draft.type} · {t.source} {draft.source}</p>
          <dl>{Object.entries(draft.fields).map(([name, value]) => <div key={name}>
            <dt>{name}</dt><dd>{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
          </div>)}</dl>
          <DraftSourceComparison draft={draft} locale={locale} />
          {draft.codec && <CodecLossDetails codec={draft.codec} locale={locale} />}
          <div className="cell-actions">
            <TradeReviewForm key={draft.version} type={draft.type} fields={draft.fields} candidate={draft.candidate}
              actor={accountId} cellDraft={!draft.codec}
              serverIssues={rejectedReview?.id === draft.id && rejectedReview.version === draft.version
                ? rejectedReview.issues : undefined}
              locale={locale} busy={busy || !!draft.codec?.report.entries.some(entry => entry.severity === 'block')}
              onConfirm={(evidence, selected, individual, reentered) =>
                void act(draft, 'POST', evidence, selected, individual, reentered)} />
            {accountId ? <Button type="button" variant="outline" disabled={busy} onClick={() => act(draft, 'DELETE')}>{t.discard}</Button>
              : <Button type="button" variant="outline" disabled={busy} aria-pressed={replaceDraft?.id === draft.id}
                  onClick={() => setReplaceDraft(draft)}>{localImport[1]}</Button>}
          </div>
        </article>
      </li>)}</ul>
      {failures.length > 0 && <details>
        <summary>{{ ko: '실패한 가져오기', en: 'Failed imports', ja: '失敗したインポート' }[locale]} ({failures.length})</summary>
        <ul className="plugin-history">{failures.map(failure => <li key={failure.id}>
          <strong>{failure.file}</strong>
          <p>{failure.converter} {failure.version} · {failure.stage} · {failure.reason}</p>
          {failure.codec && <CodecLossDetails codec={failure.codec} locale={locale} />}
          <code>{failure.id}</code>{failure.firstFailure && <> · <code>{failure.firstFailure}</code></>}
        </li>)}</ul>
      </details>}
    </dialog>
  </>
}
