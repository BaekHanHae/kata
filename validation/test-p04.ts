import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import 'fake-indexeddb/auto'
import { tradeValues, type EvidenceBook } from '../src/core/trade-review'
import { getDocument, saveDocument, type DocumentRecord } from '../src/core/store'
import { createQuoteCompiler, readPdfText } from '../src/export/quote-engine'
import { compareQuotePdf, exportQuotePdf, prepareQuoteExport, QuoteExportIssue } from '../src/export/quote-export'
import { quoteSkin } from '../src/export/quote-skin'

const at = '2026-12-04T00:00:00.000Z'

async function confirmed(): Promise<DocumentRecord> {
  const type = '견적서'
  const fields = {
    건명: '서울 시스템 개발 #안내', 거래처: '株式会社サンプル', 담당: '문서 담당자', 유효기한: '2026-12-31',
    상태: '승인', 항목: [{ 품목: '기본 모듈', 수량: 2, 단가: 12000 }, { 품목: '追加設定', 수량: 3, 단가: 12000 }],
    소비세: 6000, 메모: 'INTERNAL-ONLY',
  }
  const values = tradeValues(type, fields)
  const book: EvidenceBook = Object.fromEntries(Object.entries(values).map(([key, value]) => [
    key, ['소계', '합계'].includes(key) ? ['a', 'b'].map(source => ({
      id: source + '-' + key, value, source: {
        kind: 'person', original: source, version: '1', position: key, actor: { kind: 'person', id: source },
        observedAt: at, recordedAt: at, observation: { id: source + key, controller: source, path: source },
      },
    })) : [],
  ]))
  const keys = Object.keys(values)
  const account = 'p04-' + crypto.randomUUID()
  const saved = await saveDocument('estimate', fields, account, {
    candidate: { evidence: book }, selected: keys, individual: keys.filter(key => !['소계', '합계'].includes(key)),
  })
  const reopened = await getDocument(saved.id, account)
  assert.deepEqual(reopened, saved)
  return reopened!
}

test('confirmed quotation compiles to a PDF and its visible CJK text and saved amounts match', async () => {
  const quote = await confirmed()
  const original = structuredClone(quote)
  const result = await exportQuotePdf(quote, async () => {
    const source = await readFile(new URL('../src/export/quote.typ', import.meta.url), 'utf8')
    const font = await readFile(new URL('../public/fonts/noto-cjk-pdf/NotoSansCJKjp-Regular.otf', import.meta.url))
    const wasm = await readFile(new URL(import.meta.resolve('@myriaddreamin/typst-ts-web-compiler/wasm')))
    return { compile: await createQuoteCompiler(source, font, () => wasm), readText: readPdfText }
  })
  const text = await readPdfText(result.pdf)
  for (const value of ['서울 시스템 개발 #안내', '株式会社サンプル', '기본 모듈', '追加設定', '12000', '60000', '6000', '66000']) {
    assert.ok(text.replace(/\s/gu, '').includes(value.replace(/\s/gu, '')), value)
  }
  assert.doesNotMatch(text, /INTERNAL-ONLY|문서담당자/)
  assert.deepEqual(quote, original)
  assert.throws(() => compareQuotePdf(result.copy, text.replace('66000', '66001')), /document-values-mismatch/)
  if (process.env.KATA_QUOTE_TEST_PDF) await writeFile(process.env.KATA_QUOTE_TEST_PDF, result.pdf)
})

test('invalid placeholder, draft, pending revision and missing review values stop before compiler initialization', async () => {
  const quote = await confirmed()
  const load = async (): Promise<never> => assert.fail('renderer must not load')
  await assert.rejects(exportQuotePdf(quote, load, quoteSkin, { id: 'unknown', version: '1.0.0' }), /unregistered-renderer/)
  const invalidSkin = { ...quoteSkin, fields: [{ ...quoteSkin.fields[0], field: '없는 칸' }, ...quoteSkin.fields.slice(1)] }
  await assert.rejects(exportQuotePdf(quote, load, invalidSkin), (error: unknown) =>
    error instanceof QuoteExportIssue && error.stage === 'skin' && error.path === '/fields/0/field')
  await assert.rejects(exportQuotePdf({ ...quote, review: undefined }, load), /not-confirmed/)
  await assert.rejects(exportQuotePdf({ ...quote, pendingRevision: 1 }, load), /not-confirmed/)
  await assert.rejects(exportQuotePdf({ ...quote, fields: { ...quote.fields, 상태: '작성중' } }, load), /not-confirmed/)
  delete quote.review!.fields.거래처
  await assert.rejects(prepareQuoteExport(quote), /not-confirmed/)
})
