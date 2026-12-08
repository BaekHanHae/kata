import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import 'fake-indexeddb/auto'
import { confirmDraft, listDrafts, parseCandidate, proposeDraft, recordImportFailure } from '../server/cell-drafts'
import { decode, findDocument, insertDocument, readTypedDocuments, referenceIssues } from '../server/cell-documents'
import { activatePlugin, deactivatePlugin, issuePluginCredential, listPluginAttempts,
  pluginScopeCurrent, readPluginScope, registerPlugin } from '../server/cell-plugins'
import { initializeCell, openCell } from '../server/cell-storage'
import { findBuiltinType } from '../src/core/builtin-types'
import { codecLossReportSchema } from '../src/core/codec-contract'
import { pluginCatalog, reviewChecks, supportsRelease, validateManifest } from '../src/core/plugin-store'
import { getDocument, listRevisionHistory, saveDocument, saveRevision, searchDocuments } from '../src/core/store'
import { calculatedTax, provenance, reviewVersion, tradeValues, validConversion,
  type Candidate, type Evidence, type EvidenceBook } from '../src/core/trade-review'
import { draftSchemas, validate, type Candidates } from '../src/core/validator'
import { compareQuotePdf, exportQuotePdf, QuoteExportIssue } from '../src/export/quote-export'

const at = '2026-12-05T00:00:00.000Z'
const reviewer = 'p14-reviewer'
const submitter = { tokenId: 'p14-fixture', name: 'Synthetic source' }
const quoteType = '견적서'
const invoiceType = '청구서'
const quote = (label: string): Candidates => ({
  건명: 'P14 ' + label, 거래처: 'Fixture buyer', 담당: 'Operator', 유효기한: '2027-01-01',
  상태: '승인', 항목: [{ 품목: 'Part', 수량: 5, 단가: 12000 }], 소비세: 6000,
})

async function isolatedCell(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const cell = openCell({ LOCAL_CELLS_DB: {
    prepare(sql) { return { bind: (...params: string[]) => ({ sql, params }) } as never },
    async batch(raw) {
      db.exec('BEGIN')
      try {
        const result = (raw as unknown as { sql: string; params: string[] }[]).map(({ sql, params }) => {
          const statement = db.prepare(sql)
          if (/^\s*SELECT\b|\bRETURNING\b/i.test(sql)) return { success: true, results: statement.all(...params) }
          return { success: true, meta: { changes: Number(statement.run(...params).changes) } }
        })
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  } }, 'local_' + '4'.repeat(48))
  await initializeCell(cell)
  return cell
}

type Cell = Awaited<ReturnType<typeof isolatedCell>>
const cells: Record<string, string> = {
  거래처: 'B2', '항목.0.품목': 'B6', '항목.0.수량': 'C6', '항목.0.단가': 'D6',
  소계: 'E11', 소비세: 'E12', 합계: 'E13',
}
const sourceFile = 'fixture.xlsx'
const sourceHash = 'a'.repeat(64)

function observed(field: string, value: unknown, source: 'file' | 'person'): Evidence {
  const file = source === 'file'
  return { id: source + '-' + field, value, source: {
    kind: source, original: file ? sourceFile : 'separate-observer', version: file ? sourceHash : '1',
    position: file && cells[field] ? '見積書!' + cells[field] : field,
    observedAt: at, recordedAt: at, actor: { kind: file ? 'plugin' : 'person', id: source },
    observation: { id: source, controller: source, path: source },
  } }
}

function approval(type: string, fields: Candidates, mode: 'independent' | 'single' | 'copy' = 'independent') {
  const values = tradeValues(type, fields)
  const evidence: EvidenceBook = Object.fromEntries(Object.entries(values).map(([field, value]) => {
    const first = observed(field, value, 'file')
    if (field !== '소계' && field !== '합계' || mode === 'single') return [field, [first]]
    const second = mode === 'copy'
      ? { ...first, id: 'copy-' + field, source: { ...first.source, observation: {
        id: 'copy', controller: 'copy', path: 'copy',
      } } }
      : observed(field, value, 'person')
    return [field, [first, second]]
  }))
  return { id: crypto.randomUUID(), candidate: { evidence }, selected: Object.keys(values), individual: [] }
}

async function pending(cell: Cell, type: string, fields: Candidates, review: ReturnType<typeof approval>) {
  await proposeDraft(cell, type, fields, submitter, review.candidate, review.id)
  const draft = (await listDrafts(cell)).find(entry => entry.id === review.id)
  assert.ok(draft)
  return { draft, confirm: () => confirmDraft(cell, draft.id, reviewer, draft.version, review.selected, review.individual) }
}

async function assertUnpublished(cell: Cell, type: string, fields: Candidates, id: string) {
  assert.equal(await getDocument(id), undefined)
  const search = await searchDocuments({ words: String(fields.건명), conditions: [{ field: '타입', operator: '=', value: type }] })
  assert.ok(!search.documents.some(record => record.id === id))
  assert.equal(search.totals.get(type), 0n)
  assert.equal(await findDocument(cell, id), undefined)
  assert.deepEqual(await cell.rows(`SELECT 1 FROM ${cell.table('index_values')} WHERE doc_id = ?`, [id]), [])
  assert.equal((await readTypedDocuments(cell, type, id)).document, null)
}

test('01 normal proposal is uncommitted until a person confirms on each path', async t => {
  const cell = await isolatedCell(t)
  const fields = quote('normal')
  const review = approval(quoteType, fields)
  assert.deepEqual(validate(draftSchemas.estimate.fields, fields), [])
  assert.deepEqual(parseCandidate(review.candidate, quoteType, fields, false), review.candidate)
  const { draft, confirm } = await pending(cell, quoteType, fields, review)
  await assertUnpublished(cell, quoteType, fields, draft.id)
  await assert.rejects(saveDocument('estimate', fields), /unconfirmed/)
  const guest = await saveDocument('estimate', fields, undefined, review)
  assert.equal((await confirm()).outcome, 'confirmed')
  assert.equal((await getDocument(guest.id))?.review?.fields.합계.value, '66000')
  assert.equal((await searchDocuments({ words: String(fields.건명), conditions: [] })).totals.get(quoteType), 66000n)
  assert.equal((await readTypedDocuments(cell, quoteType, draft.id)).document?.review?.fields.합계.value, '66000')
  assert.equal((await listDrafts(cell)).length, 0)
  assert.equal((await confirm()).outcome, 'confirmed')
  assert.equal((await readTypedDocuments(cell, quoteType)).documents?.length, 1)
})

for (const [number, mode] of [['02', 'single'], ['03', 'copy']] as const) {
  test(number + ' insufficient independent evidence keeps both paths uncommitted (' + mode + ')', async t => {
    const cell = await isolatedCell(t)
    const fields = quote(mode)
    const review = approval(quoteType, fields, mode)
    assert.deepEqual(provenance(tradeValues(quoteType, fields), review.candidate.evidence)
      .filter(field => field.issue).map(({ field, issue }) => [field, issue]),
    [['소계', 'independent-sources-required'], ['합계', 'independent-sources-required']])
    const { draft, confirm } = await pending(cell, quoteType, fields, review)
    await assert.rejects(saveDocument('estimate', fields, undefined, review), /unconfirmed-fields/)
    assert.deepEqual(await confirm(), { outcome: 'invalid', reason: 'unconfirmed-fields',
      issues: ['소계', '합계'].map(field => ({ field, code: 'independent-sources-required' })) })
    assert.equal((await listDrafts(cell))[0].id, draft.id)
    await assertUnpublished(cell, quoteType, fields, draft.id)
  })
}

test('04 observed XLSX tax and core calculation stay separate on rejection', async t => {
  const cell = await isolatedCell(t)
  const fields = { ...quote('tax conflict'), 소비세: 4800 }
  const review = approval(quoteType, fields)
  const conversion = { attempt: review.id, file: sourceFile, hash: sourceHash, converter: 'kata-plugin-xlsx',
    version: '0.3.2', locations: Object.fromEntries(Object.entries(cells).map(([key, cell]) =>
      [key, { sheet: '見積書', cells: cell }])) }
  const candidate = { ...review.candidate, conversion }
  assert.equal(tradeValues(quoteType, fields).소계, '60000')
  assert.equal(candidate.evidence.소비세[0].source.position, '見積書!E12')
  assert.equal(candidate.evidence.소비세[0].value, 4800)
  assert.equal(calculatedTax(quoteType, fields), 6000)
  assert.ok(validConversion(conversion, tradeValues(quoteType, fields)))
  assert.ok(parseCandidate(candidate, quoteType, fields, true))
  const { draft, confirm } = await pending(cell, quoteType, fields, { ...review, candidate })
  await assert.rejects(saveDocument('estimate', fields, undefined, review), /tax-source-mismatch/)
  assert.deepEqual(await confirm(), { outcome: 'invalid', reason: 'tax-source-mismatch',
    issues: [{ field: '소비세', code: 'tax-source-mismatch' }] })
  const [retained] = await listDrafts(cell)
  assert.equal(retained.fields.소비세, 4800)
  assert.equal(retained.candidate.evidence.소비세[0].value, 4800)
  await assertUnpublished(cell, quoteType, fields, draft.id)
})

test('05 unresolved estimate reference is blocked at server ingress and on both save paths', async t => {
  const cell = await isolatedCell(t)
  const reference = 'doc:' + crypto.randomUUID()
  const fields = { 건명: 'P14 missing reference', 거래처: 'Fixture buyer', 담당: 'Operator',
    상태: '발행됨', 청구일: '2026-12-05', 입금기한: '2027-01-01', 항목: quote('reference').항목,
    소비세: 6000, 근거견적: reference, 거래근거: reference }
  assert.deepEqual(validate(draftSchemas.invoice.fields, fields), [])
  assert.ok((await referenceIssues(cell, invoiceType, fields)).some(issue =>
    issue.field === '근거견적' && issue.code === 'reference'))
  const review = approval(invoiceType, fields)
  await assert.rejects(saveDocument('invoice', fields, undefined, review), /estimate-reference/)
  // Exercise revalidation with a synthetic pending row, bypassing the rejecting MCP ingress.
  const { draft, confirm } = await pending(cell, invoiceType, fields, review)
  assert.match((await confirm()).reason ?? '', /근거견적: referenced estimate not found in this cell/)
  assert.equal((await listDrafts(cell))[0].id, draft.id)
  await assertUnpublished(cell, invoiceType, fields, draft.id)
})

test('06 revoked plugin scope cannot create a draft or failure attempt', async t => {
  const cell = await isolatedCell(t)
  const { manifest, releaseHash } = pluginCatalog[0]
  assert.ok('manifest' in validateManifest(manifest))
  assert.equal(supportsRelease(manifest), true)
  assert.equal(findBuiltinType(quoteType, 2)?.type_version, 2)
  const { id } = await registerPlugin(cell, reviewer, manifest, releaseHash)
  await activatePlugin(cell, reviewer, id, [...reviewChecks])
  const credential = await issuePluginCredential(cell, reviewer, id)
  const scope = await readPluginScope(cell, id, credential)
  assert.ok(scope)
  const plugin = { tokenId: scope.tokenId, name: manifest.name }
  await deactivatePlugin(cell, reviewer, id)
  assert.equal(await readPluginScope(cell, id, credential), undefined)
  assert.equal(await pluginScopeCurrent(cell, scope), false)
  const fields = quote('revoked')
  const review = approval(quoteType, fields)
  await assert.rejects(proposeDraft(cell, quoteType, fields, plugin, review.candidate, review.id, scope), /Registration inactive/)
  await assert.rejects(recordImportFailure(cell, { id: crypto.randomUUID(), file: sourceFile,
    hash: sourceHash, converter: manifest.id, version: manifest.version, stage: 'extract', reason: 'fixture' },
  plugin, scope), /Registration inactive/)
  assert.equal((await listPluginAttempts(cell, id)).attempts.length, 0)
  assert.equal((await listDrafts(cell)).length, 0)
  await assertUnpublished(cell, quoteType, fields, review.id)
})

test('07 contract comparison blocks old confirmation after a loss-only change', async t => {
  const cell = await isolatedCell(t)
  const fields = quote('loss only')
  const review = approval(quoteType, fields)
  const report = codecLossReportSchema.parse({ attemptId: review.id,
    coverage: { checked: ['formula'], unassessed: [] }, entries: [{
      kind: 'formula', sourcePosition: '見積書!E11', targetField: '소계', effect: 'only cached value retained',
      severity: 'info', action: 'display source position',
    }] })
  const updated = codecLossReportSchema.parse({ ...report, entries: [{ ...report.entries[0],
    severity: 'review', action: 'compare with original again' }] })
  const { draft } = await pending(cell, quoteType, fields, review)
  assert.equal(parseCandidate({ ...review.candidate, lossReport: updated }, quoteType, fields, false), undefined)
  assert.equal(await reviewVersion(fields), await reviewVersion({ ...fields }))
  assert.equal(draft.version, await reviewVersion([quoteType, { fields, candidate: review.candidate, tokenId: submitter.tokenId }]))
  // Contract oracle only. The v1 wire cannot carry these reports and its saves are deliberately not invoked.
  const confirmationKey = async (version: string, loss: typeof report) => reviewVersion([version, await reviewVersion(loss)])
  const guestVersion = await reviewVersion(fields)
  for (const version of [guestVersion, draft.version]) {
    const decision = async (seen: string) => seen === await confirmationKey(version, updated)
      ? 'current-confirmation' : 'stale-confirmation'
    assert.equal(await decision(await confirmationKey(version, report)), 'stale-confirmation')
    assert.equal(await decision(await confirmationKey(version, structuredClone(updated))), 'current-confirmation')
  }
  await assertUnpublished(cell, quoteType, fields, draft.id)
})

test('08 changed edit base is rejected locally; v1 server sync can retain a sibling revision', async t => {
  const cell = await isolatedCell(t)
  const fields = { 제목: 'P14 edit base', 담당: 'Owner', 기한: '2027-01-01', 할일: ['Inspect'], 상태: '대기' }
  const root = await saveDocument('workOrder', fields, undefined, {
    candidate: { evidence: {} }, selected: [], individual: [],
  })
  const current = await saveRevision(root, { ...fields, 담당: 'First editor' })
  await assert.rejects(saveRevision(root, { ...fields, 담당: 'Second editor' }), /conflict/)
  assert.equal((await listRevisionHistory(root.id)).revisions.length, 1)
  assert.equal((await getDocument(root.id))?.revisionId, current.revisionId)
  const serverRecord = (type: string, row: Candidates, id = crypto.randomUUID()) => {
    const record = decode({ id, type, fields: row, created_at: at, updated_at: at })
    assert.notEqual(typeof record, 'string')
    if (typeof record === 'string') throw new Error(record)
    return record
  }
  assert.equal((await insertDocument(cell, serverRecord(root.type, fields, root.id))).status, 'inserted')
  const branch = (editor: string) => serverRecord('문서 개정', {
    원본: 'doc:' + root.id, 이전: 'doc:' + root.id, 차수: 2, 작성자: editor,
    타입: root.type, 값: { ...fields, 담당: editor },
  })
  const first = branch('First editor')
  const second = branch('Second editor')
  assert.equal((await insertDocument(cell, first)).status, 'inserted')
  assert.ok(await findDocument(cell, first.id))
  // Contract oracle compares the selected base with the current head, before any save.
  for (const head of [current.revisionId, first.id]) {
    assert.ok(head)
    const decision = (base: string) => base === head ? 'current-base' : 'stale-base-revision'
    assert.equal(decision(root.id), 'stale-base-revision')
    assert.equal(decision(head), 'current-base')
  }
  assert.equal(await findDocument(cell, second.id), undefined)
  assert.equal((await insertDocument(cell, second)).status, 'inserted')
  assert.equal((await findDocument(cell, second.id))?.fields.이전, 'doc:' + root.id)
})

test('09 PDF value mismatch yields no artifact and leaves stored amounts intact', async () => {
  const fields = quote('output')
  const record = await saveDocument('estimate', fields, undefined, approval(quoteType, fields))
  const returned: unknown[] = []
  let checked = 0
  const text = '御見積書 件名：P14 output 取引先：Fixture buyer 有効期限：2027-01-01 No. 品目 数量 単価 JPY 1. Part × 5 ¥ 12000 小計 JPY 60000 消費税 JPY 6000 合計 JPY 66000'
  await assert.rejects(async () => returned.push(await exportQuotePdf(record, async () => ({
    async compile(copy) {
      assert.deepEqual([copy.subtotal, copy.tax, copy.total], ['60000', '6000', '66000'])
      compareQuotePdf(copy, text)
      return new TextEncoder().encode('%PDF-fixture')
    },
    async readText() {
      checked++
      return text.replace('66000', '66001')
    },
  }))), (error: unknown) => error instanceof QuoteExportIssue && error.stage === 'output'
    && error.path === '/pdf/text' && error.code === 'document-values-mismatch')
  assert.equal(checked, 1)
  assert.equal(returned.length, 0)
  assert.equal((await getDocument(record.id))?.review?.fields.합계.value, '66000')
})
