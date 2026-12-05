import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import 'fake-indexeddb/auto'
import { ruleBasedCodec } from '../src/core/codec'
import { extractEstimate } from '../src/core/estimate-codec'
import { extractInvoice } from '../src/core/invoice-codec'
import { listDocuments } from '../src/core/store'
import { calculatedTax } from '../src/core/trade-review'
import { draftSchemas, validate } from '../src/core/validator'

const categories = ['Codec ID', 'Version', 'Supported Formats', 'Supported Types', 'Capabilities', 'Input Schema',
  'Output Schema', 'Validation', 'Loss Report', 'Provenance', 'Permissions']

test('P1-3 audit records a verdict and local evidence in all 33 cells', () => {
  const report = new URL('../docs/phase1-3-report.md', import.meta.url)
  const matrix = readFileSync(report, 'utf8').split('## 계약 감사표\n\n')[1].split('\n\n')[0].split('\n')
  const cells = (row: string) => row.trim().slice(1, -1).split('|').map(cell => cell.trim())
  assert.deepEqual(cells(matrix[0]), ['경로', ...categories])
  assert.deepEqual(matrix.slice(2).map(row => cells(row)[0]), ['XLSX 0.3.2', '텍스트 코덱', '반출 렌더러'])
  for (const row of matrix.slice(2)) {
    const entries = cells(row).slice(1)
    assert.equal(entries.length, 11)
    for (const entry of entries) {
      assert.match(entry, /^\*\*(충족|일부|없음|해당 없음)\*\*\s+\S/)
      const link = entry.match(/\[[^\]]+\]\(([^)#]+)(?:#[^)]+)?\)$/)
      assert.ok(link, entry)
      assert.doesNotThrow(() => readFileSync(new URL(link[1], report)))
    }
  }
})

test('P1-3 text preserves exact candidates in three normal cases and exposes a negated estimate as invalid input', async t => {
  const owner = 'p13-' + crypto.randomUUID()
  const year = 2026
  const item = { 품목: '점검', 단가: 500, 수량: 2 }
  const estimatePrefix = '건명: 연말 견적, 거래처: 테스트상사, 담당: 유나, 유효기한: 12월 20일, 항목: 점검 2개 500円'
  const estimateFields = { 건명: '연말 견적', 거래처: '테스트상사', 담당: '유나', 유효기한: '2026-12-20' }
  await t.test('work order v1', () => {
    const fields = ruleBasedCodec.extract('제목: 납품 점검, 담당: 유나, 기한: 12월 20일, 할일: 수량 확인, 상태: 대기', year)
    assert.deepEqual(fields, { 제목: '납품 점검', 담당: '유나', 기한: '2026-12-20', 할일: ['수량 확인'], 상태: '대기' })
    assert.deepEqual(validate(draftSchemas.workOrder.fields, fields), [])
  })
  await t.test('estimate v2', () => {
    const fields = extractEstimate(estimatePrefix + ', 상태: 승인', year)
    assert.deepEqual(fields, { ...estimateFields, 항목: [item], 상태: '승인' })
    const tax = calculatedTax('견적서', fields)
    assert.equal(tax, 100)
    assert.deepEqual(validate(draftSchemas.estimate.fields, { ...fields, 소비세: tax }), [])
  })
  await t.test('invoice v2', () => {
    const { fields, estimateHint } = extractInvoice('건명: 연말 청구, 거래처: 테스트상사, 담당: 유나, 청구일: 12월 1일, 입금기한: 12월 20일, 근거 견적: 연말 견적, 항목: 점검 2개 500円, 상태: 발행됨', year)
    assert.deepEqual(fields, { 건명: '연말 청구', 거래처: '테스트상사', 담당: '유나', 청구일: '2026-12-01',
      입금기한: '2026-12-20', 항목: [item], 상태: '발행됨' })
    assert.equal(estimateHint, '연말 견적')
    assert.ok(validate(draftSchemas.invoice.fields, fields).some(issue => issue.field.name === '근거견적' && issue.code === 'required'))
  })
  await t.test('negation remains an unparsed item and does not become approved status', () => {
    const input = estimatePrefix + ', 승인 아님'
    assert.equal(input.slice(62, 67), '승인 아님')
    const fields = extractEstimate(input, year)
    assert.deepEqual(fields, { ...estimateFields, 항목: [item, '승인 아님'], 상태: '작성중' })
    assert.ok(validate(draftSchemas.estimate.fields, fields).some(issue => issue.field.name === '항목' && issue.code === 'type'))
  })
  assert.deepEqual(await listDocuments(owner), [])
})
