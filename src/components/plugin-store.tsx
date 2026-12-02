import { useEffect, useId, useState, type FormEvent } from 'react'
import { manageCell } from '../core/cell-management'
import { reviewChecks, type Manifest, type PluginAttempt, type PluginRegistration, type PluginRelease } from '../core/plugin-store'
import { Button } from './ui/button'

const labels = {
  ko: { title: '플러그인 스토어', catalog: '검토된 릴리스', registrations: '이 셀의 등록', register: '등록',
    active: '활성', inactive: '비활성', incompatible: '호환 불가', activate: '검증을 확인하고 활성화', disable: '해제',
    checks: ['정상 파일의 원본·후보 대조와 사람 확인', '빈 셀의 위치와 실패 표시',
      '본체 청구에서 다른 거래 참조 차단', '첫 실패와 재처리 이력 조회'],
    gate: '이 릴리스의 격리된 통합 실측 결과를 확인한 항목만 선택하세요.',
    types: '대상 타입', contract: '요구 계약', connections: '요구 연결', none: '없음', formats: '입력 형식',
    note: '계약명은 스토어 표기입니다. MCP는 계약명을 보내지 않으며 본체가 등록된 변환기 이름과 버전을 대조합니다.',
    credential: '제출 자격 발급', token: '외부 도구에 이 자격을 설정하세요. 재발급 시 기존 자격이 만료됩니다.',
    run: '지정 XLSX를 복사해 로컬 변환 도구에서 실행하고, 결과만 등록 자격으로 /api/mcp에 제출하세요.',
    history: '제출·실패·재처리 이력', refresh: '새로 고침', more: '더 보기', empty: '아직 기록이 없습니다.',
    first: '첫 실패', attempt: '시도', saved: '셀에 저장했습니다.', failed: '요청을 처리하지 못했습니다.',
    status: { failed: '실패', pending: '검토 대기', confirmed: '확정', discarded: '폐기' } },
  en: { title: 'Plugin store', catalog: 'Reviewed releases', registrations: 'Cell registrations', register: 'Register',
    active: 'Active', inactive: 'Inactive', incompatible: 'Incompatible', activate: 'Attest and activate', disable: 'Deactivate',
    checks: ['Compare original values and candidates, then confirm a valid file', 'Locate a blank-cell failure',
      'Block an invoice linked to a different trade', 'Find a failed import and its retry'],
    gate: 'Select each check only after reviewing the isolated integration results for this release.',
    types: 'Target types', contract: 'Required contract', connections: 'Required connections', none: 'None', formats: 'Input formats',
    note: 'The contract name is a store label. MCP sends no contract name. Kata compares the registered converter name and version.',
    credential: 'Issue submission credential', token: 'Set this credential in your external tool. Reissuing revokes the previous credential.',
    run: 'Run the converter outside Kata on a copy of the specified XLSX. Submit only the result to /api/mcp using the registration credential.',
    history: 'Submissions, failures and retries', refresh: 'Refresh', more: 'Show more', empty: 'No records yet.',
    first: 'First failure', attempt: 'Attempt', saved: 'Saved to this cell.', failed: 'Could not complete the request.',
    status: { failed: 'Failed', pending: 'Awaiting review', confirmed: 'Confirmed', discarded: 'Discarded' } },
  ja: { title: 'プラグインストア', catalog: 'レビュー済みリリース', registrations: 'セルの登録', register: '登録',
    active: '有効', inactive: '無効', incompatible: '非互換', activate: '検証を確認して有効化', disable: '無効化',
    checks: ['正常ファイルの原本と候補を照合し、人が確定', '空セルの位置と失敗を表示',
      '別取引を参照する請求書を拒否', '初回の失敗と再試行を照会'],
    gate: 'このリリースの隔離環境での検証結果を確認した項目を選択してください。',
    types: '対象の型', contract: '必須の契約', connections: '必須の接続', none: 'なし', formats: '入力形式',
    note: '契約名はストア上の表記です。MCPで送信せず、登録済みの変換器名とバージョンを照合します。',
    credential: '提出用の認証情報を発行', token: '外部ツールに設定してください。再発行すると以前の認証情報は失効します。',
    run: '指定された XLSX のコピーを外部ツールで変換し、登録時の認証情報で結果のみを /api/mcp に提出してください。',
    history: '提出・失敗・再試行履歴', refresh: '更新', more: 'さらに表示', empty: '記録がありません。',
    first: '最初の失敗', attempt: '試行', saved: 'セルに保存しました。', failed: '処理できませんでした。',
    status: { failed: '失敗', pending: '確認待ち', confirmed: '確定', discarded: '破棄' } },
}
type Locale = keyof typeof labels
type Store = { catalog: PluginRelease[]; registrations: PluginRegistration[]; next?: string }
type History = { id: string; attempts: PluginAttempt[]; next?: string }

export function PluginManifestDetails({ manifest, locale }: { manifest: Manifest; locale: Locale }) {
  const t = labels[locale]
  return <dl className="plugin-manifest">
    <div><dt>{t.formats}</dt><dd>{manifest.inputFormats.map(format => format.extensions.join(', ')).join(' · ')}</dd></div>
    <div><dt>{t.types}</dt><dd>{manifest.targetTypes.map(type => type.typeName + ' v' + type.typeVersion).join(' · ')}</dd></div>
    <div><dt>{t.contract}</dt><dd>{manifest.requiredContract.id}@{manifest.requiredContract.version}</dd></div>
    <div><dt>{t.connections}</dt><dd>{manifest.requiredConnections.map(connection => connection.kind + ' / ' + connection.id).join(' · ') || t.none}</dd></div>
  </dl>
}

export function PluginStore({ accountId, locale }: { accountId: string; locale: Locale }) {
  const t = labels[locale]
  const id = useId()
  const [store, setStore] = useState<Store>()
  const [history, setHistory] = useState<History>()
  const [credential, setCredential] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ error: boolean; text: string }>()

  useEffect(() => {
    let current = true
    manageCell<Store>(accountId, 'plugins').then(data => { if (current) setStore(data) }, error => {
      if (current) setNotice({ error: true, text: error instanceof Error ? error.message : '' })
    })
    return () => { current = false }
  }, [accountId])

  async function action(run: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setNotice(undefined)
    setCredential(undefined)
    try { await run() }
    catch (error) { setNotice({ error: true, text: error instanceof Error ? error.message : t.failed }) }
    finally { setBusy(false) }
  }

  function update(method: 'POST' | 'DELETE', body: object) {
    void action(async () => {
      const response = await manageCell<{ registration: PluginRegistration }>(accountId, 'plugins', method, body)
      setStore(current => current && ({ ...current, registrations: [
        ...current.registrations.filter(row => row.id !== response.registration.id).map(row =>
          response.registration.active && row.manifest.id === response.registration.manifest.id ? { ...row, active: false } : row),
        response.registration,
      ] }))
      setNotice({ error: false, text: t.saved })
    })
  }

  function attest(event: FormEvent<HTMLFormElement>, registration: PluginRegistration) {
    event.preventDefault()
    update('POST', { id: registration.id, action: 'activate', checks: new FormData(event.currentTarget).getAll('checks') })
  }

  function showHistory(registration: string, cursor?: string) {
    void action(async () => {
      const query = new URLSearchParams({ history: registration, ...(cursor ? { after: cursor } : {}) })
      const result = await manageCell<Omit<History, 'id'>>(accountId, `plugins?${query}`)
      setHistory(current => ({ ...result, id: registration, attempts: cursor && current?.id === registration
        ? [...current.attempts, ...result.attempts] : result.attempts }))
    })
  }

  return <details className="plugin-store">
    <summary>{t.title}</summary>
    <p>{t.note}</p>
    {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.text || t.failed}</p>}
    <h3>{t.catalog}</h3>
    {store?.catalog.map(release => <article key={release.releaseHash}>
      <h4>{release.manifest.name} {release.manifest.version}</h4>
      <PluginManifestDetails manifest={release.manifest} locale={locale} />
      <Button type="button" variant="outline" disabled={busy || store.registrations.some(row => row.releaseHash === release.releaseHash)}
        onClick={() => update('POST', { action: 'register', manifest: release.manifest, releaseHash: release.releaseHash })}>{t.register}</Button>
    </article>)}
    <h3>{t.registrations}</h3>
    {store?.registrations.map(row => <article key={row.id}>
      <h4 id={id + row.id}>{row.manifest.name} {row.manifest.version} · {
        !row.compatible ? t.incompatible : row.active ? t.active : t.inactive}</h4>
      <PluginManifestDetails manifest={row.manifest} locale={locale} />
      <p className="plugin-digest"><code>SHA-256 {row.releaseHash}</code></p>
      {row.active ? <>
        <p>{t.run}</p>
        <div className="cell-actions">
          <Button type="button" variant="outline" disabled={busy || !row.compatible} onClick={() => void action(async () => {
            const result = await manageCell<{ credential: string }>(accountId, 'plugins', 'POST', { action: 'credential', id: row.id })
            setCredential(result.credential)
          })}>{t.credential}</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => update('DELETE', { id: row.id })}>{t.disable}</Button>
        </div>
      </> : row.compatible && <form onSubmit={event => attest(event, row)} aria-labelledby={id + row.id}>
        <fieldset disabled={busy}>
          <legend>{t.gate}</legend>
          {reviewChecks.map((check, i) => <label key={check}>
            <input id={id + row.id + check} type="checkbox" name="checks" value={check} required /> {t.checks[i]}
          </label>)}
          <Button type="submit">{t.activate}</Button>
        </fieldset>
      </form>}
      <Button type="button" variant="outline" disabled={busy} onClick={() => showHistory(row.id)}>
        {t.history}{history?.id === row.id ? ' · ' + t.refresh : ''}
      </Button>
      {history?.id === row.id && <>
        {!history.attempts.length && <p>{t.empty}</p>}
        <ul className="plugin-history">{history.attempts.map(attempt => <li key={attempt.id}>
          <p>{t.status[attempt.status]} · {attempt.file}</p>
          {attempt.reason && <p>{attempt.stage} · {attempt.reason}</p>}
          <p>{t.attempt} <code>{attempt.id}</code></p>
          {attempt.firstFailure && <p>{t.first} <code>{attempt.firstFailure}</code></p>}
        </li>)}</ul>
        {history.next && <Button type="button" disabled={busy} onClick={() => showHistory(row.id, history.next)}>{t.more}</Button>}
      </>}
    </article>)}
    {store?.next && <Button type="button" disabled={busy} onClick={() => void action(async () => {
      const page = await manageCell<Store>(accountId, `plugins?after=${store.next}`)
      setStore(current => current && ({ ...page, registrations: [...current.registrations, ...page.registrations] }))
    })}>{t.more}</Button>}
    {credential && <label>{t.token}<input type="text" value={credential} readOnly autoComplete="off"
      onFocus={event => event.currentTarget.select()} /></label>}
  </details>
}
