import { CircleUserRound } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { authClient, type AuthSession } from '../lib/auth-client'
import { Button } from './ui/button'

export const accountLabels = {
  en: {
    title: 'Account', signIn: 'Sign in', signUp: 'Create account', guest: 'Continue as guest',
    guestStatus: 'Guest', email: 'Email', password: 'Password', google: 'Continue with Google',
    syncHint: 'Sign in to sync across devices.',
    linkGoogle: 'Link Google account', googlePending: 'Google sign-in is unavailable or could not be completed.',
    loading: 'Checking session…', busy: 'Please wait…', signOut: 'Sign out', sessions: 'Signed-in devices',
    current: 'This device', lastUsed: 'Last active', revoke: 'Sign out this device',
    invalid: 'Check your email and password.', duplicate: 'An account with this email already exists.',
    passwordLength: 'Use a password between 8 and 128 characters.',
    failed: 'Could not complete the account request. Try again.', unknown: 'Unknown device',
  },
  ko: {
    title: '계정', signIn: '로그인', signUp: '가입', guest: '게스트로 계속',
    guestStatus: '게스트', email: '이메일', password: '비밀번호', google: 'Google로 계속',
    syncHint: '로그인하면 기기 간 동기화됩니다',
    linkGoogle: 'Google 계정 연결', googlePending: 'Google 로그인을 사용할 수 없거나 인증을 완료하지 못했습니다.',
    loading: '세션 확인 중…', busy: '잠시 기다려 주세요…', signOut: '로그아웃', sessions: '로그인된 기기',
    current: '이 기기', lastUsed: '최근 사용', revoke: '이 기기 로그아웃',
    invalid: '이메일과 비밀번호를 확인하세요.', duplicate: '이 이메일로 가입한 계정이 있습니다.',
    passwordLength: '비밀번호는 8~128자로 입력하세요.',
    failed: '계정 요청을 완료하지 못했습니다. 다시 시도하세요.', unknown: '알 수 없는 기기',
  },
  ja: {
    title: 'アカウント', signIn: 'ログイン', signUp: '新規登録', guest: 'ゲストとして続ける',
    guestStatus: 'ゲスト', email: 'メールアドレス', password: 'パスワード', google: 'Googleで続ける',
    syncHint: 'ログインすると端末間で同期できます',
    linkGoogle: 'Googleアカウントを連携', googlePending: 'Googleログインを利用できないか、認証を完了できませんでした。',
    loading: 'セッションを確認中…', busy: 'しばらくお待ちください…', signOut: 'ログアウト', sessions: 'ログイン中の端末',
    current: 'この端末', lastUsed: '最終利用', revoke: 'この端末をログアウト',
    invalid: 'メールアドレスとパスワードを確認してください。', duplicate: 'このメールアドレスは登録済みです。',
    passwordLength: 'パスワードは8〜128文字で入力してください。',
    failed: 'アカウント処理に失敗しました。もう一度お試しください。', unknown: '不明な端末',
  },
} as const

type Labels = (typeof accountLabels)[keyof typeof accountLabels]
type Mode = 'signIn' | 'signUp'

export function AccountChip({ email, locale, onOpen }: {
  email?: string; locale: keyof typeof accountLabels; onOpen: () => void
}) {
  const t = accountLabels[locale]
  const hintId = useId()
  return <div className="account-chip-group">
    <button type="button" className="account-chip" aria-haspopup="dialog" aria-describedby={email ? undefined : hintId}
      onClick={onOpen}>
      <span className={`account-chip-avatar${email ? '' : ' guest'}`} aria-hidden="true">
        {email ? Array.from(email)[0].toLocaleUpperCase(locale) : <CircleUserRound />}
      </span>
      <span className="account-chip-label" title={email}>{email || t.guestStatus}</span>
    </button>
    {!email && <p id={hintId} className="account-chip-hint">{t.syncHint}</p>}
  </div>
}

function oauthUrls() {
  const callbackURL = new URL('/', location.origin).href
  return { callbackURL, errorCallbackURL: callbackURL + '?auth-error=google' }
}

export function AuthForm({ t, onSignedIn }: { t: Labels; onSignedIn: () => void }) {
  const [mode, setMode] = useState<Mode>('signIn')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const id = useId()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email')).trim()
    const password = String(form.get('password'))
    setError('')
    setBusy(true)
    try {
      const result = mode === 'signUp'
        ? await authClient.signUp.email({ email, password, name: email.split('@')[0] })
        : await authClient.signIn.email({ email, password, rememberMe: true })
      if (!result.error) onSignedIn()
      else if (result.error.code === 'USER_ALREADY_EXISTS' || result.error.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') setError(t.duplicate)
      else if (result.error.code === 'INVALID_EMAIL_OR_PASSWORD') setError(t.invalid)
      else if (result.error.code === 'PASSWORD_TOO_SHORT' || result.error.code === 'PASSWORD_TOO_LONG') setError(t.passwordLength)
      else setError(t.failed)
    } catch {
      setError(t.failed)
    } finally {
      setBusy(false)
    }
  }

  async function google() {
    setBusy(true)
    setError('')
    try {
      const { error } = await authClient.signIn.social({ provider: 'google', ...oauthUrls() })
      if (error) setError(t.googlePending)
    } catch {
      setError(t.googlePending)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="account-controls">
      <form key={mode} className="account-form" onSubmit={submit} aria-label={t[mode]}>
        <label htmlFor={id + '-email'}>{t.email}</label>
        <input id={id + '-email'} name="email" type="email" autoComplete="username" spellCheck={false} required />
        <label htmlFor={id + '-password'}>{t.password}</label>
        <input id={id + '-password'} name="password" type="password"
          autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
          minLength={mode === 'signUp' ? 8 : undefined} maxLength={128} required />
        <Button type="submit" disabled={busy}>{busy ? t.busy : t[mode]}</Button>
      </form>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => {
        setMode(mode === 'signIn' ? 'signUp' : 'signIn')
        setError('')
      }}>{mode === 'signIn' ? t.signUp : t.signIn}</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={google}>{t.google}</Button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

function deviceName(agent: string | null | undefined, unknown: string) {
  if (!agent) return unknown
  const browser = agent.includes('Edg') ? 'Edge' : /Firefox|FxiOS/.test(agent) ? 'Firefox'
    : /Chrome|Chromium|CriOS/.test(agent) ? 'Chrome' : agent.includes('Safari') ? 'Safari' : ''
  const system = /iPhone|iPad/.test(agent) ? 'iOS / iPadOS' : agent.includes('Android') ? 'Android'
    : agent.includes('Windows') ? 'Windows' : agent.includes('Mac OS') ? 'macOS' : agent.includes('Linux') ? 'Linux' : ''
  return [browser, system].filter(Boolean).join(' · ') || unknown
}

export function AccountSettings({ session, locale, focusOnOpen, onSignedIn }: {
  session?: AuthSession | null
  locale: keyof typeof accountLabels
  focusOnOpen: boolean
  onSignedIn: () => void
}) {
  const t = accountLabels[locale]
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  useEffect(() => {
    if (focusOnOpen) {
      heading.current?.focus({ preventScroll: true })
      heading.current?.scrollIntoView({ block: 'start' })
    }
  }, [focusOnOpen])
  return (
    <section className="account-settings" aria-labelledby={headingId}>
      <h3 id={headingId} ref={heading} tabIndex={-1}>{t.title}</h3>
      {session ? <DeviceList key={session.session.id} session={session} locale={locale} />
        : <><p>{t.guestStatus}</p><AuthForm t={t} onSignedIn={onSignedIn} /></>}
    </section>
  )
}

function DeviceList({ session, locale }: { session: AuthSession; locale: keyof typeof accountLabels }) {
  const t = accountLabels[locale]
  const [devices, setDevices] = useState<AuthSession['session'][]>()
  const [failed, setFailed] = useState(false)
  const [googleFailed, setGoogleFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    authClient.listSessions().then(({ data, error }) => {
      if (!active) return
      if (error) setFailed(true)
      else setDevices(data ?? [])
    }, () => { if (active) setFailed(true) })
    return () => { active = false }
  }, [])

  async function changeSessions(device?: AuthSession['session']) {
    setBusy(true)
    setFailed(false)
    try {
      const current = !device || device.id === session.session.id
      const result = current ? await authClient.signOut() : await authClient.revokeSession({ token: device.token })
      if (result.error) setFailed(true)
      else if (device && !current) setDevices(list => list?.filter(item => item.id !== device.id))
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  async function linkGoogle() {
    setBusy(true)
    setGoogleFailed(false)
    try {
      const { error } = await authClient.linkSocial({ provider: 'google', ...oauthUrls() })
      setGoogleFailed(!!error)
    } catch {
      setGoogleFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="account-controls">
      <p>{session.user.email}</p>
      <Button type="button" variant="outline" onClick={() => changeSessions()} disabled={busy}>{t.signOut}</Button>
      <Button type="button" variant="ghost" onClick={linkGoogle} disabled={busy}>{t.linkGoogle}</Button>
      <h4>{t.sessions}</h4>
      {!devices && !failed && <p role="status">{t.loading}</p>}
      {devices && <ul className="session-list">{devices.map(device => (
        <li key={device.id}>
          <strong>{deviceName(device.userAgent, t.unknown)}</strong>
          {device.id === session.session.id && <span>{t.current}</span>}
          <span>{t.lastUsed} <time dateTime={new Date(device.updatedAt).toISOString()}>{new Date(device.updatedAt).toLocaleString(locale)}</time></span>
          <Button type="button" variant="outline" onClick={() => changeSessions(device)} disabled={busy}>{t.revoke}</Button>
        </li>
      ))}</ul>}
      {failed && <p role="alert">{t.failed}</p>}
      {googleFailed && <p role="alert">{t.googlePending}</p>}
    </div>
  )
}
