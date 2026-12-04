import { useId, useRef, useState, type FormEvent } from 'react'
import type { DocumentRecord } from '../core/store'
import { Button } from './ui/button'

type Invite = { id: string; type: string; from: string; expiresAt: number; status: string }
type Entry = { id: string; status: string; localId?: string; itemType?: string; source: unknown; approval: unknown;
  confirmationVersion?: string; confirmer?: string; localRevision?: string; actor?: string; recipient?: string }
type Status = { address?: string; key: { version: number; fingerprint: string } | null; restoring: boolean;
  keys?: { version: number; fingerprint: string; closedAt: string | null }[]; invites: Invite[]; incoming: Entry[]; outgoing: Entry[] }
type Review = { document: unknown; fields: unknown; hold?: string; confirmation: string }
type Send = { id: string; revision: string; peer: string; code: string; selected: string[] }
const limit = 512 * 1024
const endpoint = '/api/cell/exchange'

export const inviteQrText = (invite: Pick<Invite, 'id'>) => invite.id

function download(file: string, name = 'document.kata-transfer') {
  const url = URL.createObjectURL(new Blob([file], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function DocumentExchangePanel({ accountId, documents, onConfirmed }: {
  accountId: string; documents: DocumentRecord[]; onConfirmed: () => void
}) {
  const id = useId()
  const [status, setStatus] = useState<Status>()
  const working = useRef(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [peer, setPeer] = useState('')
  const [current, setCurrent] = useState('')
  const [qr, setQr] = useState<{ code: string; url: string }>()
  const [preview, setPreview] = useState<{ request: Send; confirmation: string; document: unknown }>()
  const [review, setReview] = useState<{ id: string; data: Review; evidence?: unknown }>()
  const [evidenceText, setEvidenceText] = useState('')
  const source = documents.find(record => record.id === current)
  const [approved, setApproved] = useState<string[]>([])
  const [sealed, setSealed] = useState<string>()
  const [backup, setBackup] = useState<string>()
  const [receipt, setReceipt] = useState<string>()

  async function request<T>(action: string, data: object = {}) {
    const result = await fetch(endpoint, { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Kata-User': accountId },
      body: JSON.stringify({ ...data, action }) })
    const body = await result.json()
    if (!result.ok) throw new Error(body.message ?? 'exchange-unavailable')
    return body as T
  }
  const refresh = async () => { setStatus(await request<Status>('status')) }
  async function run(task: () => Promise<void>, notice?: string) {
    if (working.current) return
    working.current = true
    setBusy(true)
    setMessage('')
    try {
      await task()
      if (notice) setMessage(notice)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'exchange-unavailable') }
    finally { working.current = false; setBusy(false) }
  }
  const manage = (action: string, data?: object) => run(async () => {
    await request(action, data)
    setPreview(undefined)
    setSealed(undefined)
    setReceipt(undefined)
    setBackup(undefined)
    await refresh()
  })
  function submit(event: FormEvent<HTMLFormElement>, task: (data: FormData) => Promise<void>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void run(() => task(form))
  }

  return <section aria-labelledby={id} className="cell-transfer document-exchange">
    <h3 id={id}>셀 간 문서 전송</h3>
    <Button type="button" variant="outline" disabled={busy} onClick={() => void run(refresh)}>전송 상태 조회</Button>
    <p role="status">{message}</p>
    {status && <>
      {status.address && <p>내 셀 주소 <code>{status.address}</code></p>}
      <p>{status.key ? <>유효 키 v{status.key.version} · 지문 <code>{status.key.fingerprint}</code></> : '유효 키 없음'}</p>
      {!!status.keys?.length && <details><summary>키 판본 이력</summary><ul>
        {status.keys.map(key => <li key={key.version}>v{key.version} · {key.closedAt ? '폐쇄' : '유효'} · <code>{key.fingerprint}</code></li>)}
      </ul></details>}
      {status.restoring && <p>전송 잠김 · 복원 이력 및 최신 상태 대조 필요</p>}
      {status.restoring && <Button type="button" disabled={busy} onClick={() => void manage('reconcile')}>복원 대조</Button>}
      {status.key && !status.restoring && <>
        <Button type="button" disabled={busy} onClick={() => void run(async () => {
          setBackup((await request<{ file: string }>('backup-journal')).file)
        })}>전송 복구 파일 준비</Button>
        {backup && <Button type="button" onClick={() => download(backup, 'journal.kata-exchange-recovery')}>전송 복구 파일 저장</Button>}
      </>}
      {status.key && status.restoring &&
        <form method="post" action={endpoint} aria-labelledby={id + '-recover'} onSubmit={event => submit(event, async form => {
          const file = form.get('recovery')
          if (!(file instanceof File) || !file.size || file.size > limit) throw new Error('512 KiB 이하의 파일을 선택하세요.')
          await request('recover-journal', { file: await file.text() })
          await refresh()
        })}>
          <h4 id={id + '-recover'}>최신 전송 복구 파일 반입</h4>
          <label>전송 복구 파일 <input name="recovery" type="file" accept=".kata-exchange-recovery" required /></label>
          <Button type="submit" disabled={busy}>이력 대조 및 복구</Button>
        </form>}
      {!status.key && !status.restoring && <Button type="button" disabled={busy} onClick={() => void manage('register')}>셀 키 발급</Button>}
      {status.key && <>
        <Button type="button" disabled={busy || status.restoring} onClick={() => void manage('rotate')}>키 교체</Button>
        <Button type="button" disabled={busy} onClick={() => void manage('close')}>키 폐쇄</Button>
      </>}
      {status.key && !status.restoring && <>
        <form method="post" action={endpoint} aria-labelledby={id + '-contact'} onSubmit={event => submit(event, async form => {
          await request('contact', { peer, fingerprint: form.get('fingerprint') })
          setMessage('상대 확인을 기록했습니다.')
        })}>
          <h4 id={id + '-contact'}>상대 셀 확인</h4>
          <label>상대 셀 주소 <input name="peer" autoCapitalize="none" spellCheck={false} required maxLength={36}
            value={peer} onChange={event => { setPeer(event.target.value.trim()); setPreview(undefined) }} /></label>
          <label>기존 연락 경로로 대조한 키 지문 <input name="fingerprint" spellCheck={false} required pattern="[a-f0-9]{64}" /></label>
          <Button type="submit" disabled={busy}>대조 기록</Button>
        </form>
        <form method="post" action={endpoint} aria-labelledby={id + '-invite'} onSubmit={event => submit(event, async form => {
          await request('invite', { peer, type: form.get('type') })
          await refresh()
        })}>
          <h4 id={id + '-invite'}>수신 초대 발급</h4>
          <label>허용 문서 <select name="type"><option>견적서</option><option>청구서</option></select></label>
          <Button type="submit" disabled={busy || !peer}>1회 초대 발급</Button>
        </form>
        <form method="post" action={endpoint} aria-labelledby={id + '-send'} onSubmit={event => submit(event, async form => {
          if (!source) throw new Error('문서를 선택하세요.')
          const requestData = { id: source.id, revision: source.revisionId ?? 'base', peer, code: String(form.get('code')).trim(),
            selected: [...approved] }
          setSealed(undefined)
          setPreview({ request: requestData, ...await request<{ confirmation: string; document: unknown }>('preview', requestData) })
        })}>
          <h4 id={id + '-send'}>송신 파일 미리보기</h4>
          <label>확정 개정 <select name="document" required value={current} onChange={event => {
            setCurrent(event.target.value)
            setApproved([])
            setPreview(undefined)
            setSealed(undefined)
          }}>
            <option value="">선택</option>
            {documents.filter(item => item.typeVersion === 2 && !!item.review && !item.pendingRevision &&
              ['견적서', '청구서'].includes(item.type) && !['작성중', '취소'].includes(String(item.fields.상태)))
              .map(item => <option key={item.id} value={item.id}>{String(item.fields.건명)} · {item.type}</option>)}
          </select></label>
          <label>상대가 발급한 초대 코드 <input name="code" spellCheck={false} required onChange={() => setPreview(undefined)} /></label>
          {source && <fieldset><legend>공개할 칸</legend>
            {Object.keys(source.fields).filter(name => name !== '메모').map(name => <label key={name}>
              <input name="selected" type="checkbox" value={name} checked={approved.includes(name)}
                onChange={event => {
                  setApproved(event.target.checked ? [...approved, name] : approved.filter(item => item !== name))
                  setPreview(undefined)
                }} /> {name}
            </label>)}
          </fieldset>}
          <Button type="submit" disabled={busy || !peer}>공개 값·근거 미리보기</Button>
        </form>
        {preview && <>
          <p>수신 셀 <code>{preview.request.peer}</code></p>
          <pre tabIndex={0}>{JSON.stringify(preview.document, null, 2)}</pre>
          <Button type="button" disabled={busy} onClick={() => void run(async () => {
            const result = await request<{ file: string }>('seal', { ...preview.request, confirmation: preview.confirmation })
            setSealed(result.file)
            setPreview(undefined)
            await refresh()
          })}>승인 및 봉인</Button>
        </>}
        {sealed && <Button type="button" onClick={() => download(sealed)}>봉인 파일 저장</Button>}
        <form method="post" action={endpoint} aria-labelledby={id + '-receive'} onSubmit={event => submit(event, async form => {
          const file = form.get('file')
          if (!(file instanceof File) || !file.size || file.size > limit) throw new Error('512 KiB 이하의 파일을 선택하세요.')
          const received = await request<{ id: string; status: string }>('receive', { file: await file.text() })
          await refresh()
          setMessage(received.status)
        })}>
          <h4 id={id + '-receive'}>전송 파일·영수증 반입</h4>
          <label>전송 파일 <input name="file" type="file" required accept=".kata-transfer,application/json" /></label>
          <Button type="submit" disabled={busy}>파일 반입</Button>
        </form>
      </>}
      <h4>수신 초대</h4>
      <ul>{status.invites.map(invite => <li key={invite.id}>
        <code>{invite.id}</code> · {invite.type} · {invite.status} · {new Date(invite.expiresAt).toLocaleString()}
        {invite.status === 'issued' && <Button type="button" disabled={busy} onClick={() => void run(async () => {
          const { toDataURL } = await import('qrcode')
          setQr({ code: invite.id, url: await toDataURL(inviteQrText(invite), { width: 164, margin: 2 }) })
        })}>QR 표시</Button>}
        {status.key && ['issued', 'consumed'].includes(invite.status) && <Button type="button" disabled={busy || status.restoring}
          onClick={() => void manage('revoke', { id: invite.id })}>철회</Button>}
      </li>)}</ul>
      {qr && status.invites.some(invite => invite.id === qr.code && invite.status === 'issued') &&
        <img src={qr.url} alt={'초대 코드 ' + qr.code} width={164} height={164} />}
      <h4>송수신 출처</h4>
      {[['발신', status.outgoing], ['수신', status.incoming]].map(([direction, entries]) =>
        <ul key={String(direction)}>{(entries as Entry[]).map(item => <li key={item.id}>
          {String(direction)} · {item.itemType} · {item.status}
          <details><summary>출처·확인·문서 매핑</summary><pre tabIndex={0}>{JSON.stringify({
            source: item.source, sourceApproval: item.approval, localDocument: item.localId, localRevision: item.localRevision,
            receiver: item.confirmer, confirmedVersion: item.confirmationVersion, sender: item.actor,
          }, null, 2)}</pre></details>
          {direction === '발신' && status.key && !status.restoring && <Button type="button" disabled={busy}
            onClick={() => void run(async () => {
              setSealed((await request<{ file: string }>('retry', { id: item.id, peer: item.recipient })).file)
            })}>기존 봉투 다시 준비</Button>}
          {direction === '수신' && status.key && !status.restoring && <>
            {item.status === 'received' && <Button type="button" disabled={busy} onClick={() => void run(async () => {
              setReview({ id: item.id, data: await request<Review>('inspect', { id: item.id }) })
              setEvidenceText('')
              setReceipt(undefined)
            })}>수신 초안 검토</Button>}
            <Button type="button" disabled={busy} onClick={() => void run(async () => {
              setReceipt((await request<{ file: string }>('receipt', { id: item.id })).file)
            })}>영수증 준비</Button>
          </>}
        </li>)}</ul>)}
      {receipt && <Button type="button" onClick={() => download(receipt, 'receipt.kata-transfer')}>영수증 저장</Button>}
      {review && status.key && !status.restoring && <>
        <h4>수신 초안과 근거</h4>
        {review.data.hold && <p>{review.data.hold}</p>}
        <pre tabIndex={0}>{JSON.stringify(review.data, null, 2)}</pre>
        <form method="post" action={endpoint} aria-labelledby={id + '-evidence'} onSubmit={event => submit(event, async () => {
          const evidence = JSON.parse(evidenceText)
          setReview({ id: review.id, evidence, data: await request<Review>('inspect', { id: review.id, evidence }) })
        })}>
          <h4 id={id + '-evidence'}>현지 독립 관측 장부</h4>
          <label>칸별 관측 증거 JSON <textarea name="evidence" required value={evidenceText} onChange={event => {
            setEvidenceText(event.target.value)
            if (review.evidence) setReview({ ...review, evidence: undefined })
          }} /></label>
          <Button type="submit" disabled={busy}>근거와 판본 대조</Button>
        </form>
        <Button type="button" disabled={busy || !!review.data.hold || review.evidence === undefined}
          onClick={() => void run(async () => {
            await request('decide', { id: review.id, confirmation: review.data.confirmation, evidence: review.evidence })
            setReview(undefined)
            await refresh()
            onConfirmed()
          })}>확인 후 확정</Button>
        <Button type="button" disabled={busy} onClick={() => void run(async () => {
          const clean = await request<Review>('inspect', { id: review.id })
          await request('decide', { id: review.id, confirmation: clean.confirmation })
          setReview(undefined)
          await refresh()
        })}>이 초안 거절</Button>
      </>}
    </>}
  </section>
}
