import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import 'fake-indexeddb/auto'
import { calculatedTax, buildReview, reviewVersion, tradeValues, type EvidenceBook } from '../src/core/trade-review'
import { saveDocument, saveRevision, saveLocalPayment, readLocalPayments } from '../src/core/store'
import { confirmDraft, listDrafts, proposeDraft } from '../server/cell-drafts'
import { decode, insertDocument } from '../server/cell-documents'
import { initializeCell, openCell } from '../server/cell-storage'
import { readCellPayments, saveCellPayment } from '../server/invoice-payments'
import type { Candidates } from '../src/core/validator'

const at = '2026-12-05T00:00:00.000Z'
const quote = (subtotal: number): Candidates => ({
  건명: 'Policy quote', 거래처: 'Test buyer', 담당: 'Operator', 유효기한: '2027-01-01',
  상태: '승인', 항목: [{ 품목: 'Part', 수량: 1, 단가: subtotal }],
})
function candidate(type: string, fields: Candidates) {
  const values = tradeValues(type, { ...fields, 소비세: fields.소비세 ?? calculatedTax(type, fields) })
  const evidence: EvidenceBook = Object.fromEntries(Object.entries(values)
    .filter(([field, value]) => value !== null && (field !== '소비세' || fields.소비세 !== undefined))
    .map(([key, value]) => [key, ['a', 'b'].map(label => ({
      id: label + key, value, source: {
        kind: 'person', original: label, version: '1', position: key, observedAt: at, recordedAt: at,
        actor: { kind: 'person', id: label }, observation: { id: label, controller: label, path: label },
      },
    }))]))
  return { candidate: { evidence }, selected: Object.keys(values), individual: [] }
}

function invoice(id: string, subtotal: number, reason?: string): Candidates {
  return { 건명: 'Policy invoice', 거래처: 'Test buyer', 담당: 'Operator', 상태: '발행됨',
    청구일: '2026-12-05', 입금기한: '2027-01-01', 항목: quote(subtotal).항목,
    근거견적: 'doc:' + id, 거래근거: 'doc:' + id, ...(reason ? { 연결사유: reason } : {}) }
}

function payment(invoice: string, id: string, amount: number) {
  return { invoice, id, amount, date: '2026-12-05', source: 'Synthetic payment ledger' }
}

function sqliteCell() {
  const db = new DatabaseSync(':memory:')
  const binding = {
    prepare(sql: string) { return { bind: (...params: string[]) => ({ sql, params }) } },
    async batch(input: { sql: string; params: string[] }[]) {
      db.exec('BEGIN')
      try {
        const result = input.map(({ sql, params }) => {
          const statement = db.prepare(sql)
          if (/^SELECT/i.test(sql) || /RETURNING/i.test(sql)) return { success: true, results: statement.all(...params) }
          return { success: true, meta: { changes: Number(statement.run(...params).changes) } }
        })
        db.exec('COMMIT')
        return result
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
  }
  return { db, cell: openCell({ LOCAL_CELLS_DB: binding as never }, 'local_' + '8'.repeat(48)) }
}

async function cloud(type: string, candidateFields: Candidates, id = crypto.randomUUID(), revision?: Candidates) {
  const fields = { ...candidateFields, 소비세: candidateFields.소비세 ?? calculatedTax(type, candidateFields) }
  const approval = candidate(type, fields)
  const review = buildReview(type, fields, approval.candidate, approval.selected, [], 'test-account', at, await reviewVersion(fields))
  const record = decode({ id, type: revision ? '문서 개정' : type, fields: revision ? { ...revision, 값: fields } : fields,
    created_at: at, updated_at: at, review })
  if (typeof record === 'string') throw new Error(record)
  return record
}

test('standard tax calculates once at subtotal and drops fractional yen', async () => {
  for (const [subtotal, tax, total] of [[60000, 6000, '66000'], [61234, 6123, '67357']] as const) {
    const fields = quote(subtotal)
    const saved = await saveDocument('estimate', fields, crypto.randomUUID(), candidate('견적서', fields))
    assert.equal(saved.fields.소비세, tax)
    assert.equal(tradeValues(saved.type, saved.fields).합계, total)
    assert.equal(saved.review?.fields.소비세.evidence[0].source.kind, 'calculation')
  }
  assert.equal(calculatedTax('견적서', { 항목: [{ 품목: 'A', 수량: 1, 단가: 9 }, { 품목: 'B', 수량: 1, 단가: 9 }] }), 1)
})

test('guest links split payments, deduplicates retries and rejects overpayment and cancellation', async () => {
  // Use the guest path so its locally confirmed revision is immediately current.
  const q = await saveDocument('estimate', quote(2728), undefined, candidate('견적서', quote(2728)))
  const fields = invoice(q.id, 2728)
  const bill = await saveDocument('invoice', fields, undefined, candidate('청구서', fields))
  await saveLocalPayment(payment(bill.id, 'first', 2000))
  assert.equal((await saveLocalPayment(payment(bill.id, 'first', 2000))).payments.length, 1)
  assert.equal((await readLocalPayments(bill.id)).summary?.balance, '1000')
  await assert.rejects(saveLocalPayment(payment(bill.id, 'excess', 1001)), /invoice-overpaid/)
  assert.deepEqual((await saveLocalPayment(payment(bill.id, 'second', 1000))).summary,
    { total: '3000', paid: '3000', balance: '0', complete: true, overpaid: false })
  const cancelled = await saveRevision(bill, { ...bill.fields, 상태: '취소' }, 'request')
  assert.equal(cancelled.fields.상태, '취소')
  const state = await readLocalPayments(bill.id)
  assert.equal(state.summary, null)
  assert.equal(state.payments.length, 2)
  await assert.rejects(saveLocalPayment(payment(bill.id, 'late', 1)), /cancelled-invoice/)
  const follows = { ...fields, 원청구: 'doc:' + bill.id, 연결사유: 'replacement' }
  await assert.rejects(saveDocument('invoice', follows, undefined, candidate('청구서', follows)), /cancelled-invoice-reference/)
  assert.ok(await saveDocument('invoice', fields, undefined, candidate('청구서', fields)))
})

test('guest checks cumulative ceiling and requires a reason for partial billing', async () => {
  const scope = crypto.randomUUID()
  const q = await saveDocument('estimate', quote(60000), scope, candidate('견적서', quote(60000)))
  const missing = invoice(q.id, 20000)
  await assert.rejects(saveDocument('invoice', missing, scope, candidate('청구서', missing)), /split-reason-required/)
  for (const amount of [20000, 40000]) {
    const fields = invoice(q.id, amount, 'partial billing')
    assert.ok(await saveDocument('invoice', fields, scope, candidate('청구서', fields)))
  }
  const excess = invoice(q.id, 1, 'excess')
  await assert.rejects(saveDocument('invoice', excess, scope, candidate('청구서', excess)), /estimate-cumulative-limit/)
})

test('server verifies external tax and concurrent billing without changing stored contract fields', async t => {
  const { db, cell } = sqliteCell()
  t.after(() => db.close())
  await initializeCell(cell)
  for (const [subtotal, tax, total] of [[60000, 6000, '66000'], [61234, 6123, '67357']] as const) {
    const fields = quote(subtotal)
    const approval = candidate('견적서', fields)
    const id = await proposeDraft(cell, '견적서', fields, { tokenId: 'test', name: 'fixture' }, approval.candidate)
    const draft = (await listDrafts(cell)).find(item => item.id === id)!
    const result = await confirmDraft(cell, id, 'test', draft.version, approval.selected, [])
    assert.equal(result.outcome, 'confirmed')
    if (result.outcome !== 'confirmed') assert.fail()
    assert.equal(result.document.fields.소비세, tax)
    assert.equal(tradeValues(result.document.type, result.document.fields).합계, total)
  }
  const quote8 = await cloud('견적서', { ...quote(60000), 소비세: 4800 })
  assert.equal((await insertDocument(cell, quote8)).reason, 'tax-source-mismatch')
  const quote10 = await cloud('견적서', quote(60000))
  assert.equal((await insertDocument(cell, quote10)).status, 'inserted')
  const missing = await cloud('청구서', invoice(quote10.id, 20000))
  assert.equal((await insertDocument(cell, missing)).reason, 'split-reason-required')
  const first = await cloud('청구서', invoice(quote10.id, 30000, 'part'))
  assert.equal((await insertDocument(cell, first)).status, 'inserted')
  const remaining = await Promise.all([1, 2].map(() => cloud('청구서', invoice(quote10.id, 30000, 'remaining'))))
  const results = await Promise.all(remaining.map(item => insertDocument(cell, item)))
  assert.equal(results.filter(item => item.status === 'inserted').length, 1)
  const lostRace = remaining.find((_, index) => results[index].status !== 'inserted')!
  assert.equal((await insertDocument(cell, lostRace)).reason, 'estimate-cumulative-limit')
})

test('server payments remain atomic with invoice policy and survive reread', async t => {
  const { db, cell } = sqliteCell()
  t.after(() => db.close())
  await initializeCell(cell)
  const q = await cloud('견적서', quote(2728))
  assert.equal((await insertDocument(cell, q)).status, 'inserted')
  const bill = await cloud('청구서', invoice(q.id, 2728))
  assert.equal((await insertDocument(cell, bill)).status, 'inserted')
  assert.equal((await saveCellPayment(cell, payment(bill.id, 'p08-1', 2000), 'operator')).summary?.balance, '1000')
  await assert.rejects(saveCellPayment(cell, payment(bill.id, 'p08-excess', 1001), 'operator'), /invoice-overpaid/)
  const results = await Promise.allSettled(['p08-2', 'p08-3'].map(id => saveCellPayment(cell, payment(bill.id, id, 1000), 'operator')))
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  const settled = await readCellPayments(cell, bill.id)
  assert.equal(settled.summary?.complete, true)
  assert.equal(settled.summary?.balance, '0')
  assert.equal(settled.payments.length, 2)
  const revision = { 원본: 'doc:' + bill.id, 이전: 'doc:' + bill.id, 차수: 2, 작성자: 'operator', 타입: '청구서', 사유: 'request' }
  const cancelled = await cloud('청구서', { ...bill.fields, 상태: '취소' }, crypto.randomUUID(), revision)
  assert.equal((await insertDocument(cell, cancelled)).status, 'inserted')
  assert.equal((await readCellPayments(cell, bill.id)).summary, null)
  await assert.rejects(saveCellPayment(cell, payment(bill.id, 'p08-late', 1), 'operator'), /cancelled-invoice/)
  const next = await cloud('청구서', invoice(q.id, 2728))
  assert.equal((await insertDocument(cell, next)).status, 'inserted')
})
