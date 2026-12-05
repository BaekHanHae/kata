import { cellEvidence, confirmedTrade, tradeValues, usableTrade, type TradeRecord } from './trade-review'
import { compareRevisions, revisionData, revisionType, snapshotDocument } from './revision'
import type { DocumentRecord } from './store'
import { addYen, compareYen, type YenAmount } from './yen'

export type Payment = { id: string; invoice: string; amount: number; date: string; source: string }

export function parsePayment(value: unknown): Payment {
  const item = value as Payment
  if (!item || typeof item.id !== 'string' || !/^[\w.-]{1,128}$/.test(item.id)
    || typeof item.invoice !== 'string' || !/^[\w-]{1,128}$/.test(item.invoice)
    || !Number.isSafeInteger(item.amount) || item.amount <= 0
    || typeof item.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)
    || !Number.isFinite(Date.parse(item.date)) || new Date(item.date).toISOString().slice(0, 10) !== item.date
    || typeof item.source !== 'string' || !item.source.trim() || item.source.length > 512) {
    throw new Error('invalid-payment')
  }
  return { id: item.id, invoice: item.invoice, amount: item.amount, date: item.date, source: item.source.trim() }
}

export function invoiceHeads(records: DocumentRecord[], includePending = true) {
  const heads = new Map<string, DocumentRecord>()
  for (const record of records) {
    if (record.type !== revisionType || !includePending && record.pendingRevision) continue
    const revision = revisionData(record.fields)
    if (revision.타입 !== '청구서') continue
    const id = revision.원본.slice(4)
    const head = heads.get(id)
    if (!head || compareRevisions(head, record) < 0) heads.set(id, record)
  }
  return new Map(records.filter(record => record.type === '청구서').map(root => [root.id, snapshotDocument(root, heads.get(root.id))]))
}

export function invoiceBalance(invoice: TradeRecord | undefined, payments: Payment[]) {
  if (!invoice || invoice.type !== '청구서' || !usableTrade(invoice.type, invoice.fields, invoice.review)) return null
  const total = tradeValues(invoice.type, invoice.fields).합계
  if (typeof total !== 'string') return null
  const paid = payments.filter(item => item.invoice === invoice.id).reduce((sum, item) => sum + BigInt(item.amount), 0n)
  const balance = String(addYen(total, -paid))
  const difference = compareYen(balance, '0')
  return { total, paid: String(paid), balance, complete: difference === 0, overpaid: difference < 0 }
}

export function invoiceMoneyIssue(candidate: TradeRecord, records: DocumentRecord[], payments: Payment[]) {
  if (!candidate.review) return
  const heads = invoiceHeads(records, false)
  if (cellEvidence(candidate.review).some(({ evidence }) => heads.get(evidence.source.original)?.fields.상태 === '취소')) {
    return 'cancelled-invoice-reference'
  }
  if (candidate.type !== '청구서') return
  const active = heads.get(candidate.id)
  if (active?.fields.상태 === '취소') return 'cancelled-invoice'
  if (candidate.fields.상태 === '취소' || candidate.fields.상태 === '작성중') return
  const root = candidate.fields.근거견적
  const base = records.find(record => 'doc:' + record.id === root)
  const pin = candidate.fields.견적개정
  const revision = typeof pin === 'string' ? records.find(record => 'doc:' + record.id === pin) : undefined
  const quote = base && snapshotDocument(base, revision)
  const limit = quote && tradeValues(quote.type, quote.fields).합계
  const total = tradeValues(candidate.type, candidate.fields).합계
  if (typeof limit !== 'string' || typeof total !== 'string') return 'estimate-amount-range'

  let cumulative: YenAmount = total
  for (const invoice of heads.values()) {
    if (invoice.id === candidate.id || invoice.fields.근거견적 !== root
      || !usableTrade(invoice.type, invoice.fields, invoice.review)) continue
    const amount = tradeValues(invoice.type, invoice.fields).합계
    if (typeof amount === 'string') cumulative = addYen(cumulative, amount)
  }
  if (compareYen(String(cumulative), limit) > 0) return 'estimate-cumulative-limit'
  const original = candidate.fields.원청구
  if (typeof original === 'string' && heads.get(original.slice(4))?.fields.상태 !== '취소') {
    return 'reissue-original-not-cancelled'
  }
  if (invoiceBalance(candidate, payments)?.overpaid) return 'invoice-overpaid'
}

export function paymentIssue(invoice: TradeRecord | undefined, payments: Payment[], proposed: Payment) {
  if (!invoice || invoice.type !== '청구서') return 'invoice-not-found'
  if (invoice.fields.상태 === '취소') return 'cancelled-invoice'
  if (!confirmedTrade(invoice.type, invoice.fields, invoice.review) || invoice.fields.상태 === '작성중') return 'unconfirmed-invoice'
  const next = invoiceBalance(invoice, [...payments, proposed])
  if (!next || next.overpaid) return 'invoice-overpaid'
}
