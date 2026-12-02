import { TradeReviewForm } from './trade-review'
import type { EvidenceBook } from '../core/trade-review'
import type { ImportFailure } from '../../server/cell-drafts'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { manageCell } from '../core/cell-management'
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
    evidence?: EvidenceBook, selected?: string[], individual?: string[]) {
    if (mutating.current) return
    mutating.current = true
    refreshId.current += 1
    setBusy(true)
    setError('')
    try {
      await manageCell(accountId, 'drafts', method, { id: draft.id, ...(method === 'POST' ? { version: draft.version, evidence, selected, individual } : {}) })
      setDrafts(current => current?.filter(item => item.id !== draft.id))
      if (method === 'POST') onConfirm()
    } catch (error) {
      setError(reason(error) || t.failed)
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
          <div className="cell-actions">
            <TradeReviewForm key={draft.version} type={draft.type} fields={draft.fields} candidate={draft.candidate}
              locale={locale} busy={busy} onConfirm={(evidence, selected, individual) =>
                void act(draft, 'POST', evidence, selected, individual)} />
            <Button type="button" variant="outline" disabled={busy} onClick={() => act(draft, 'DELETE')}>{t.discard}</Button>
          </div>
        </article>
      </li>)}</ul>
    </dialog>
  </>
}
