import { useState, type FormEvent } from 'react'
import { readLocalPayments, saveLocalPayment, type DocumentRecord } from '../core/store'
import type { Payment } from '../core/invoice-money'
import { formatYen } from '../core/yen'
import { Button } from './ui/button'

type PaymentState = Awaited<ReturnType<typeof readLocalPayments>>
const endpoint = '/api/cell/payments'
const labels = {
  ko: ['입금 기록', '조회', '입금 식별자', '금액 (JPY)', '입금일', '출처', '입금 등록', '입금 합계', '잔액', '완납', '취소 또는 미확정 청구'],
  en: ['Payments', 'Load', 'Payment ID', 'Amount (JPY)', 'Payment date', 'Source', 'Record payment', 'Paid', 'Balance', 'Paid in full', 'Cancelled or unconfirmed invoice'],
  ja: ['入金記録', '表示', '入金識別子', '金額（JPY）', '入金日', '出典', '入金登録', '入金合計', '残高', '完納', '取消または未確定の請求'],
} as const

export function InvoicePayments({ record, accountId, synced, locale }: {
  record: DocumentRecord; accountId?: string; synced: boolean; locale: keyof typeof labels
}) {
  const [title, load, paymentId, amount, date, source, save, paid, balance, complete, unavailable] = labels[locale]
  const [state, setState] = useState<PaymentState>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function request(payment?: Payment) {
    const response = await fetch(payment ? endpoint : endpoint + '?invoice=' + encodeURIComponent(record.id), {
      method: payment ? 'POST' : 'GET',
      headers: { 'X-Kata-User': accountId ?? '', 'Content-Type': 'application/json' },
      body: payment ? JSON.stringify(payment) : undefined,
    })
    const value = await response.json()
    if (!response.ok) throw new Error(value.message)
    return value as PaymentState
  }
  async function run(payment?: Payment) {
    setBusy(true)
    setError('')
    try {
      if (accountId && !synced) throw new Error('payment-cell-unavailable')
      const next = accountId ? await request(payment)
        : payment ? await saveLocalPayment(payment, accountId) : await readLocalPayments(record.id, accountId)
      setState(next)
      return true
    } catch (error) {
      setError(error instanceof Error ? error.message : 'payment-unavailable')
      return false
    } finally { setBusy(false) }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    void run({ invoice: record.id, id: String(data.get('payment-id')), amount: Number(data.get('amount')),
      date: String(data.get('date')), source: String(data.get('source')) }).then(ok => { if (ok) form.reset() })
  }
  return <details>
    <summary>{title}</summary>
    <Button type="button" disabled={busy} onClick={() => void run()}>{load}</Button>
    <p role="status">{error || (state?.summary
      ? `${paid} ${formatYen.format(state.summary.paid)} · ${balance} ${formatYen.format(state.summary.balance)}${state.summary.complete ? ' · ' + complete : ''}`
      : state ? unavailable : '')}</p>
    {!!state?.payments.length && <ul>{state.payments.map(payment => <li key={payment.id}>
      {payment.date} · {formatYen.format(payment.amount)} · {payment.source} · {payment.id}
    </li>)}</ul>}
    {state?.summary && record.fields.상태 !== '취소' && <form method="post" action={endpoint} onSubmit={submit}>
      <label>{paymentId}<input name="payment-id" required maxLength={128} pattern="[A-Za-z0-9_.\\-]+" /></label>
      <label>{amount}<input name="amount" required inputMode="numeric" pattern="[0-9]+" /></label>
      <label>{date}<input name="date" type="date" required /></label>
      <label>{source}<input name="source" required maxLength={512} /></label>
      <Button type="submit" disabled={busy}>{save}</Button>
    </form>}
  </details>
}
