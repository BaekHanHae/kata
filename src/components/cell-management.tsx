import { tradeValues } from '../core/trade-review'
import { TradeReviewForm } from './trade-review'
import type { AmountReentry, EvidenceBook, ReviewIssue } from '../core/trade-review'
import type { ImportFailure } from '../../server/cell-drafts'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { CellManagementError, manageCell } from '../core/cell-management'
import type { CellDraft } from '../../server/cell-drafts'
import { Button } from './ui/button'

const labels = {
  en: {
    tokens: 'Cell tokens', tokenName: 'Token name', issue: 'Create token', revoke: 'Revoke token', revoked: 'Revoked',
    oneTime: 'Copy this token now. It is shown only once.', copy: 'Copy token', hide: 'Hide token', copied: 'Token copied.',
    lastUsed: 'Last used', never: 'Never', inbox: 'Draft inbox', refresh: 'Refresh drafts', close: 'Close',
    source: 'Submitted by', confirm: 'Confirm draft', discard: 'Discard draft', empty: 'No pending drafts.',
    failed: 'Could not complete the request.',
  },
  ko: {
    tokens: '셀 토큰', tokenName: '토큰 이름', issue: '토큰 발급', revoke: '토큰 폐기', revoked: '폐기됨',
    oneTime: '토큰은 한 번만 표시됩니다. 지금 복사하세요.', copy: '토큰 복사', hide: '토큰 숨기기', copied: '토큰을 복사했습니다.',
    lastUsed: '마지막 사용', never: '사용한 적 없음', inbox: '초안함', refresh: '초안 새로고침', close: '닫기',
    source: '제출 토큰', confirm: '초안 확정', discard: '초안 버리기', empty: '대기 중인 초안이 없습니다.',
    failed: '요청을 완료하지 못했습니다.',
  },
  ja: {
    tokens: 'セルトークン', tokenName: 'トークン名', issue: 'トークンを発行', revoke: 'トークンを失効', revoked: '失効済み',
    oneTime: 'トークンは一度だけ表示されます。今すぐコピーしてください。', copy: 'トークンをコピー', hide: 'トークンを隠す', copied: 'トークンをコピーしました。',
    lastUsed: '最終利用', never: '未使用', inbox: '下書き一覧', refresh: '下書きを更新', close: '閉じる',
    source: '送信トークン', confirm: '下書きを確定', discard: '下書きを破棄', empty: '保留中の下書きはありません。',
    failed: 'リクエストを完了できませんでした。',
  },
}

type Locale = keyof typeof labels
type Token = { id: string; name: string; fingerprint: string; lastUsedAt: string | null; revokedAt: string | null }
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
    const name = new FormData(form).get('name')
    setError('')
    setCopied(false)
    setBusy(true)
    try {
      const { token } = await manageCell<{ token: string }>(accountId, 'tokens', 'POST', { name })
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
      <strong>{token.name}</strong><code>{token.fingerprint}</code>
      <span>{t.lastUsed} {token.lastUsedAt ? new Date(token.lastUsedAt).toLocaleString(locale) : t.never}</span>
      {token.revokedAt ? <span>{t.revoked}</span> : <Button type="button" variant="outline" disabled={busy}
        onClick={() => revoke(token.id)}>{t.revoke}</Button>}
    </li>)}</ul>
    {error && <p role="alert">{error}</p>}
  </section>
}

export function DraftSourceComparison({ draft, locale }: { draft: CellDraft; locale: Locale }) {
  const conversion = draft.candidate.conversion
  if (!conversion) return null
  const t = {
    ko: ['원본 셀과 후보 대조', '칸', '원본 관측값', '후보값', '원본 위치'],
    en: ['Compare source cells and candidates', 'Field', 'Source value', 'Candidate', 'Source location'],
    ja: ['元のセルと候補を照合', '項目', '原本の観測値', '候補値', '原本の位置'],
  }[locale]
  const values = tradeValues(draft.type, draft.fields)
  return <details>
    <summary>{t[0]}</summary>
    <p>{conversion.file} · {conversion.converter} {conversion.version}</p>
    <table className="draft-source-values">
      <thead><tr>{t.slice(1).map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{Object.entries(values).map(([field, value]) => {
        const location = conversion.locations[field]
        const position = location && location.sheet + '!' + location.cells
        const observed = draft.candidate.evidence[field]?.filter(item => item.source.kind === 'file'
          && item.source.original === conversion.file && item.source.version === conversion.hash
          && item.source.position === position).map(item => String(item.value))
        return <tr key={field}><th scope="row">{field}</th><td>{[...new Set(observed)].join(' / ') || '—'}</td>
          <td>{value == null ? '—' : String(value)}</td><td>{position ?? '—'}</td></tr>
      })}</tbody>
    </table>
  </details>
}

export function DraftInbox({ accountId, locale, onConfirm }: {
  accountId: string; locale: Locale; onConfirm: () => void
}) {
  const t = labels[locale]
  const dialog = useRef<HTMLDialogElement>(null)
  const refreshId = useRef(0)
  const mutating = useRef(false)
  const [drafts, setDrafts] = useState<CellDraft[]>()
  const [failures, setFailures] = useState<ImportFailure[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [rejectedReview, setRejectedReview] = useState<{ id: string; version: string; issues: ReviewIssue[] }>()
  const id = useId()

  const refresh = useCallback(async (showError = false) => {
    if (mutating.current) return
    const revision = ++refreshId.current
    try {
      const result = await manageCell<{ drafts: CellDraft[]; failures: ImportFailure[] }>(accountId, 'drafts')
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
      await manageCell(accountId, 'drafts', method, { id: draft.id,
        ...(method === 'POST' ? { version: draft.version, evidence, selected, individual, reentered } : {}) })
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
          <div className="cell-actions">
            <TradeReviewForm key={draft.version} type={draft.type} fields={draft.fields} candidate={draft.candidate}
              actor={accountId} cellDraft serverIssues={rejectedReview?.id === draft.id && rejectedReview.version === draft.version
                ? rejectedReview.issues : undefined}
              locale={locale} busy={busy} onConfirm={(evidence, selected, individual, reentered) =>
                void act(draft, 'POST', evidence, selected, individual, reentered)} />
            <Button type="button" variant="outline" disabled={busy} onClick={() => act(draft, 'DELETE')}>{t.discard}</Button>
          </div>
        </article>
      </li>)}</ul>
      {failures.length > 0 && <details>
        <summary>{{ ko: '실패한 가져오기', en: 'Failed imports', ja: '失敗したインポート' }[locale]} ({failures.length})</summary>
        <ul className="plugin-history">{failures.map(failure => <li key={failure.id}>
          <strong>{failure.file}</strong>
          <p>{failure.converter} {failure.version} · {failure.stage} · {failure.reason}</p>
          <code>{failure.id}</code>{failure.firstFailure && <> · <code>{failure.firstFailure}</code></>}
        </li>)}</ul>
      </details>}
    </dialog>
  </>
}
