import { invoiceBalance, invoiceHeads, parsePayment, paymentIssue, type Payment } from '../src/core/invoice-money'
import type { DocumentRecord } from '../src/core/store'
import { stable } from '../src/core/trade-review'
import type { CellDatabase } from './cell-storage'

export async function invoiceMoneySnapshot(cell: CellDatabase) {
  const documents = cell.table('documents')
  const events = cell.table('events')
  const trade = "type IN ('견적서', '청구서', '문서 개정')"
  const [docs, entries] = await cell.batch([
    { sql: `SELECT id, type, fields, created_at, updated_at, type_version FROM ${documents} WHERE ${trade}` },
    { sql: `SELECT new_value FROM ${events} WHERE field = '입금'` },
  ])
  const records = (docs.results ?? []).map(row => {
    const { _kataReview: review, ...fields } = JSON.parse(String(row.fields))
    return { id: String(row.id), type: String(row.type), fields, review, typeVersion: Number(row.type_version),
      createdAt: String(row.created_at), updatedAt: String(row.updated_at) } satisfies DocumentRecord
  })
  const payments: Payment[] = (entries.results ?? []).map(row => parsePayment(JSON.parse(String(row.new_value))))
  // Document revisions and payment observations are append-only. A different
  // count means the write has to reevaluate the checked snapshot.
  const guard = `(SELECT count(*) FROM ${documents} WHERE ${trade}) = CAST(? AS INTEGER)
    AND (SELECT count(*) FROM ${events} WHERE field = '입금') = CAST(? AS INTEGER)`
  return { records, payments, guard, params: [String(records.length), String(payments.length)] }
}

export async function readCellPayments(cell: CellDatabase, invoice: string) {
  const snapshot = await invoiceMoneySnapshot(cell)
  const payments = snapshot.payments.filter(item => item.invoice === invoice)
  return { payments, summary: invoiceBalance(invoiceHeads(snapshot.records).get(invoice), payments) }
}

export async function saveCellPayment(cell: CellDatabase, input: unknown, actor: string) {
  const payment = parsePayment(input)
  for (let attempt = 0; attempt < 4; attempt++) {
    const snapshot = await invoiceMoneySnapshot(cell)
    const previous = snapshot.payments.find(item => item.id === payment.id)
    if (previous) {
      if (stable(previous) !== stable(payment)) throw new Error('payment-id-conflict')
      return readCellPayments(cell, payment.invoice)
    }
    const invoice = invoiceHeads(snapshot.records).get(payment.invoice)
    const issue = paymentIssue(invoice, snapshot.payments, payment)
    if (issue) throw new Error(issue)
    const [inserted] = await cell.batch([{
      sql: `INSERT INTO ${cell.table('events')} (id, doc_id, revision, field, new_value, actor, created_at)
        SELECT ?, ?, 0, '입금', ?, ?, ? WHERE ${snapshot.guard} ON CONFLICT(id) DO NOTHING`,
      params: ['payment:' + payment.id, payment.invoice, stable(payment), actor, new Date().toISOString(), ...snapshot.params],
    }])
    if (inserted.meta?.changes) return readCellPayments(cell, payment.invoice)
  }
  throw new Error('payment-concurrent-write')
}
