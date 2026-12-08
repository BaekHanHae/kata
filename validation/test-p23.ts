import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { serveCellMcp } from '../server/cell-mcp'
import { confirmCodecRevision, confirmDraft, listDrafts, listImportFailures, type CellDraft } from '../server/cell-drafts'
import { decode, findDocument, insertDocument, pullRevisions, readTypedDocuments, referenceIssues } from '../server/cell-documents'
import { activatePlugin, deactivatePlugin, issuePluginCredential, registerPlugin } from '../server/cell-plugins'
import { initializeCell, openCell, type CellDatabase, type CellEnv } from '../server/cell-storage'
import { codecSubmissionV2, type CodecSubmissionPin } from '../src/core/codec-submission'
import { importContract, pluginCatalog, reviewChecks } from '../src/core/plugin-store'
import { calculatedTax, reviewVersion, tradeValues, type EvidenceBook } from '../src/core/trade-review'
import { confirmGuestCodecDraft, getDocument, listGuestCodecDrafts, listVisibleDocuments,
  saveDocument, saveRevision, submitGuestCodecDraft } from '../src/core/store'
import type { Candidates } from '../src/core/validator'
import { exportQuotePdf, QuoteExportIssue } from '../src/export/quote-export'
import { CodecLossDetails, DraftSourceComparison } from '../src/components/cell-management'

const { manifest, releaseHash } = pluginCatalog[0]
const v1 = {
  codecId: manifest.id, implementationVersion: manifest.version, releaseHash, descriptorVersion: 1,
  contract: importContract, operation: 'create', direction: 'output',
  target: { kind: 'builtin', ...manifest.targetTypes[0] },
} satisfies CodecSubmissionPin
const v2 = { ...v1, contract: codecSubmissionV2 } satisfies CodecSubmissionPin
const offer = (supports: CodecSubmissionPin[], requiresLossReport = false) => ({ supports, requiresLossReport })

const actor = 'p22-fixture'
async function fixture(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  let pause: { entered: () => void; release: Promise<void> } | undefined
  function pauseWrite() {
    let entered!: () => void
    let resume!: () => void
    const starting = new Promise<void>(resolve => { entered = resolve })
    const release = new Promise<void>(resolve => { resume = resolve })
    pause = { entered, release }
    return { entered: starting, resume }
  }
  const database = {
    prepare(sql: string) {
      return { bind(...values: string[]) {
        return {
          sql,
          execute() {
            const statement = db.prepare(sql)
            if (/^\s*SELECT\b|\bRETURNING\b/i.test(sql)) return { success: true, results: statement.all(...values) }
            return { success: true, meta: { changes: Number(statement.run(...values).changes) } }
          },
          async raw() {
            const statement = db.prepare(sql)
            statement.setReturnArrays(true)
            return statement.all(...values)
          },
        }
      } }
    },
    async batch(statements: { sql: string; execute(): unknown }[]) {
      if (pause && statements.some(({ sql }) => sql.startsWith('INSERT INTO ') && sql.includes('_documents (id, type, type_version'))) {
        const waiting = pause
        pause = undefined
        waiting.entered()
        await waiting.release
      }
      db.exec('BEGIN')
      try {
        const results = statements.map(statement => statement.execute())
        db.exec('COMMIT')
        return results
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
  }
  const env = { ACCOUNTS_DB: database, LOCAL_CELLS_DB: database } as unknown as CellEnv
  for (const name of ['0000_accounts', '0001_cells']) {
    db.exec(readFileSync(new URL('../migrations/accounts/' + name + '.sql', import.meta.url), 'utf8'))
  }
  const cell = openCell(env, 'local_' + '2'.repeat(48))
  db.prepare('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)')
    .run(actor, actor, actor + '@invalid.example')
  db.prepare('INSERT INTO cells (user_id, cell_db_id, created_at) VALUES (?, ?, 0)').run(actor, cell.id)
  await initializeCell(cell)
  const registration = await registerPlugin(cell, actor, manifest, releaseHash)
  await activatePlugin(cell, actor, registration.id, [...reviewChecks])
  const credential = await issuePluginCredential(cell, actor, registration.id)

  async function send(raw: string, negotiation: boolean) {
    const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      Authorization: 'Bearer ' + credential })
    if (negotiation) headers.set('Kata-Codec-Negotiation', '1')
    const response = await serveCellMcp({ env, request: new Request('http://localhost/mcp', {
      method: 'POST', headers, body: Buffer.from(raw),
    }) })
    return { status: response.status, body: await response.json() }
  }
  async function call(name: string, args: unknown, negotiation = true) {
    const response = await send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name, arguments: args } }), negotiation)
    return response.body.result?.structuredContent ?? response.body
  }
  async function count() {
    return (await cell.rows(`SELECT
      (SELECT count(*) FROM ${cell.table('plugin_registrations')} WHERE active=1) AS active,
      (SELECT count(*) FROM ${cell.table('import_attempts')}) AS attempts,
      (SELECT count(*) FROM ${cell.table('drafts')}) AS drafts,
      (SELECT count(*) FROM ${cell.table('documents')}) AS documents`))[0]
  }
  return { cell, registration, count, call, send, pauseWrite }
}

const type = v2.target.typeName
const date = '2026-12-07T00:00:00.000Z'
const quote = { 건명: 'P23 견적', 거래처: 'Fixture', 담당: 'Fixture', 유효기한: '2027-12-31', 상태: '승인',
  항목: [{ 품목: 'Part', 수량: 5, 단가: 12000 }], 소비세: 6000 }
const position = (field: string) => field === '소계' ? '見積書!E11' : field === '소비세' ? '見積書!E12' : '見積書!E13'
const loss = { kind: 'formula', sourcePosition: '見積書!E11', targetField: '소계', severity: 'info',
  effect: 'Cached total', action: 'Check the workbook' }
function submission(fields = quote, severity = 'info') {
  const attemptId = 'v2:' + crypto.randomUUID()
  const values = tradeValues(type, fields)
  return {
    offer: offer([v2], true), selection: v2, reportVersion: 1,
    result: { attemptId, codecId: v2.codecId, version: v2.implementationVersion, documentType: v2.target,
      outcome: 'proposal', proposal: { kind: 'create', fields },
      provenance: { attempt: { kind: 'initial' }, observations: Object.entries(values).map(([field, value]) => ({
        kind: 'file', sourceId: 'fixture.xlsx', sha256: 'a'.repeat(64), sourcePosition: position(field),
        targetField: field, observer: 'fixture', observedAt: date, value,
      })) }, lossReport: { attemptId, coverage: { checked: ['quotation sheet'], unassessed: ['other sheets'] },
        entries: [{ ...loss, severity }] } },
  }
}
function evidence(draft: CellDraft, mode: 'independent' | 'single' | 'copy'): EvidenceBook {
  if (mode === 'single') return {}
  return Object.fromEntries(['소계', '합계'].map(field => {
    const original = draft.candidate.evidence[field][0]
    const claim = mode === 'copy' ? { ...original, id: 'copy:' + field, source: { ...original.source,
      observation: { id: 'copy', controller: 'copy', path: 'copy' } } } : {
      id: 'ledger:' + field, value: original.value, source: {
        kind: 'person' as const, original: 'independent-ledger', version: '1', position: field,
        observedAt: date, recordedAt: date, actor: { kind: 'person' as const, id: 'reviewer' },
        observation: { id: 'ledger', controller: 'reviewer', path: 'ledger' },
      },
    }
    return [field, [claim]]
  }))
}
function confirm(cell: CellDatabase, draft: CellDraft, mode: 'independent' | 'single' | 'copy') {
  return confirmDraft(cell, draft.id, 'reviewer', draft.version, Object.keys(tradeValues(type, draft.fields)), [], evidence(draft, mode))
}
async function submit(f: Awaited<ReturnType<typeof fixture>>, input = submission()) {
  const response = await f.call('submit_codec_result_v2', input)
  assert.equal(response.valid, true, JSON.stringify(response))
  const draft = (await listDrafts(f.cell)).find(item => item.id === response.draftId)
  assert.ok(draft)
  assert.deepEqual(draft.codec?.report, input.result.lossReport)
  return draft
}

for (const [mode, expected] of [['independent', 'confirmed'], ['single', 'invalid'], ['copy', 'invalid']] as const) {
  test(`v2 product submission and confirmation use ${mode} evidence`, async t => {
    const f = await fixture(t)
    const draft = await submit(f)
    assert.equal((await readTypedDocuments(f.cell, type)).documents.length, 0)
    const rendered = renderToStaticMarkup(createElement(DraftSourceComparison, { draft, locale: 'ko' }))
    const lossScreen = renderToStaticMarkup(createElement(CodecLossDetails, { codec: draft.codec!, locale: 'ko' }))
    assert.match(rendered, /見積書!E11/)
    assert.match(rendered, /66000/)
    assert.match(lossScreen, /other sheets/)
    assert.match(lossScreen, /Check the workbook/)
    assert.doesNotMatch(lossScreen, /조사 범위에서 무손실/)
    const decision = await confirm(f.cell, draft, mode)
    assert.equal(decision.outcome, expected)
    const saved = await findDocument(f.cell, draft.id)
    if (expected === 'confirmed') {
      assert.equal(saved?.review?.fields.합계.value, '66000')
      assert.equal(saved.review?.codecApproval?.reportId, draft.codec?.reportId)
      assert.equal(saved.review?.draftApproval?.actor, 'reviewer')
    } else {
      assert.equal(saved, undefined)
      assert.equal((await readTypedDocuments(f.cell, type)).documents.length, 0)
      assert.deepEqual(await confirm(f.cell, draft, mode), { outcome: 'invalid', reason: 'unconfirmed-fields' })
    }
  })
}

test('tax conflict and blocking loss remain pending after human confirmation', async t => {
  const f = await fixture(t)
  const wrongTax = await submit(f, submission({ ...quote, 소비세: 4800 }))
  assert.equal(wrongTax.fields.소비세, 4800)
  assert.equal(calculatedTax(type, wrongTax.fields), 6000)
  assert.deepEqual(await confirm(f.cell, wrongTax, 'independent'), { outcome: 'invalid', reason: 'tax-source-mismatch' })
  const blocked = await submit(f, submission(quote, 'block'))
  assert.deepEqual(await confirm(f.cell, blocked, 'independent'), { outcome: 'invalid', reason: 'blocking-codec-loss' })
  assert.equal((await readTypedDocuments(f.cell, type)).documents.length, 0)
})

test('a revoked registration cannot submit v2 proposal or failure, and unknown coverage stays unknown', async t => {
  const f = await fixture(t)
  const input = submission()
  input.result.lossReport.entries = []
  const draft = await submit(f, input)
  assert.doesNotMatch(renderToStaticMarkup(createElement(CodecLossDetails, { codec: draft.codec!, locale: 'ko' })), /무손실/)
  const failure = (wire = submission()) => {
    const { proposal: _proposal, ...metadata } = wire.result
    return { ...wire, result: { ...metadata, outcome: 'failure', documentType: null,
      failure: { stage: 'extract', reason: 'Empty quantity at 見積書!C6', unknownTypeReason: 'Read failed before type determination' },
      provenance: { attempt: { kind: 'initial' }, observations: [], unavailableReason: 'Empty quantity in fixture' },
    } }
  }
  const acceptedFailure = await f.call('submit_codec_result_v2', failure())
  assert.equal(acceptedFailure.valid, true, JSON.stringify(acceptedFailure))
  assert.equal((await listImportFailures(f.cell))[0].codec?.report.attemptId, acceptedFailure.attemptId)
  assert.equal((await f.call('confirm_draft', { id: draft.id })).error.code, -32602)
  await deactivatePlugin(f.cell, actor, f.registration.id)
  for (const args of [submission(), failure()]) {
    const response = await f.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'submit_codec_result_v2', arguments: args } }), true)
    assert.equal(response.status, 401)
  }
  assert.deepEqual({ ...await f.count() }, { active: 0, attempts: 2, drafts: 1, documents: 0 })
})

test('loss-only replacement and candidate replacement invalidate open confirmation versions', async t => {
  const f = await fixture(t)
  const first = await submit(f)
  async function replace(draft: CellDraft, input: ReturnType<typeof submission>) {
    const response = await f.call('replace_codec_draft_v2', { id: draft.id, version: draft.version, submission: input })
    assert.equal(response.valid, true, JSON.stringify(response))
    const replaced = (await listDrafts(f.cell))[0]
    assert.equal(replaced.id, draft.id)
    assert.notEqual(replaced.version, draft.version)
    return replaced
  }
  const changedReport = await replace(first, submission(quote, 'review'))
  assert.deepEqual(changedReport.fields, first.fields)
  assert.notEqual(changedReport.codec?.reportId, first.codec?.reportId)
  const stale = await Promise.all([confirm(f.cell, first, 'independent'), confirm(f.cell, first, 'independent')])
  assert.deepEqual(stale, Array(2).fill({ outcome: 'invalid', reason: 'stale-confirmation' }))
  assert.deepEqual(await confirm(f.cell, changedReport, 'single'), { outcome: 'invalid', reason: 'codec-loss-review-required' })
  const changedCandidate = await replace(changedReport, submission({ ...quote, 건명: 'New candidate' }, 'review'))
  assert.equal(changedCandidate.codec?.reportId, changedReport.codec?.reportId)
  assert.deepEqual(await confirm(f.cell, changedReport, 'independent'), { outcome: 'invalid', reason: 'stale-confirmation' })
  assert.equal((await confirm(f.cell, changedCandidate, 'independent')).outcome, 'confirmed')
  const saved = await findDocument(f.cell, first.id)
  assert.equal(saved?.fields.건명, 'New candidate')
  assert.deepEqual(saved.review?.codecApproval, { attemptId: changedCandidate.codec?.report.attemptId,
    reportId: changedCandidate.codec?.reportId, disposition: 'reviewed' })
})

test('guest v2 product path agrees on confirmation, tax, and stale report/candidate changes', async () => {
  const before = (await listVisibleDocuments()).length
  for (const mode of ['single', 'copy', 'independent'] as const) {
    const guest = await submitGuestCodecDraft(submission())
    const draft = (await listGuestCodecDrafts()).find(item => item.id === guest.id)
    assert.deepEqual(draft, structuredClone(guest))
    const selected = Object.keys(tradeValues(type, guest.fields))
    const additional = evidence({ ...guest, source: 'guest', created_at: '' }, mode)
    if (mode === 'independent') {
      const saved = await confirmGuestCodecDraft(guest, additional, selected, [])
      assert.equal(saved.review?.fields.합계.value, '66000')
      assert.equal(saved.review?.codecApproval?.reportId, guest.codec.reportId)
      assert.equal((await getDocument(guest.id))?.review?.codecApproval?.reportId, guest.codec.reportId)
    } else {
      await assert.rejects(confirmGuestCodecDraft(guest, additional, selected, []), /unconfirmed-fields/)
      assert.equal(await getDocument(guest.id), undefined)
      assert.equal((await listVisibleDocuments()).length, before)
    }
  }
  assert.equal((await listVisibleDocuments()).length, before + 1)
  const invalid = await submitGuestCodecDraft(submission({ ...quote, 소비세: 4800 }))
  await assert.rejects(confirmGuestCodecDraft(invalid, {}, [], []), /tax-source-mismatch/)
  assert.equal(await getDocument(invalid.id), undefined)
  const original = await submitGuestCodecDraft(submission())
  const replaced = await submitGuestCodecDraft(submission(quote, 'review'), original)
  assert.deepEqual(replaced.fields, original.fields)
  const selected = Object.keys(tradeValues(type, original.fields))
  const independent = evidence({ ...original, source: 'guest', created_at: '' }, 'independent')
  const stale = await Promise.allSettled([
    confirmGuestCodecDraft(original, independent, selected, []),
    confirmGuestCodecDraft(original, independent, selected, []),
  ])
  assert.ok(stale.every(result => result.status === 'rejected' && result.reason.message === 'stale-confirmation'))
  const candidate = await submitGuestCodecDraft(submission({ ...quote, 건명: 'Guest replacement' }, 'review'), replaced)
  await assert.rejects(confirmGuestCodecDraft(replaced, independent, selected, []), /stale-confirmation/)
  const saved = await confirmGuestCodecDraft(candidate, independent, selected, [])
  assert.equal(saved.fields.건명, 'Guest replacement')
  const next = await saveRevision(saved, { ...saved.fields, 건명: 'First guest edit' })
  await assert.rejects(saveRevision(saved, { ...saved.fields, 건명: 'Old guest edit' }), /stale-base-revision/)
  assert.equal((await getDocument(saved.id))?.revisionId, next.revisionId)
})

test('a replacement arriving at the draft-to-document write wins over an open confirmation', async t => {
  const f = await fixture(t)
  const original = await submit(f)
  const wait = f.pauseWrite()
  const confirming = confirm(f.cell, original, 'independent')
  await wait.entered
  try {
    const replaced = await f.call('replace_codec_draft_v2', {
      id: original.id, version: original.version, submission: submission(quote, 'review'),
    })
    assert.equal(replaced.valid, true)
  } finally { wait.resume() }
  assert.deepEqual(await confirming, { outcome: 'invalid', reason: 'stale-confirmation' })
  assert.equal(await findDocument(f.cell, original.id), undefined)
  assert.equal((await listDrafts(f.cell))[0].codec?.report.entries[0].severity, 'review')
})

test('new codec change approval rejects a concurrent stale base while legacy sync retains siblings', async t => {
  const f = await fixture(t)
  const draft = await submit(f)
  assert.equal((await confirm(f.cell, draft, 'independent')).outcome, 'confirmed')
  const root = await findDocument(f.cell, draft.id)
  assert.ok(root?.review?.codecApproval)
  const { reportId } = root.review.codecApproval
  const request = (title: string) => ({ documentId: root.id, baseRevision: root.id, reportId,
    snapshot: { ...root.fields, 건명: title }, selected: [], individual: [] })
  const wait = f.pauseWrite()
  const stale = confirmCodecRevision(f.cell, 'reviewer-b', request('Second editor'))
  await wait.entered
  try {
    const first = await confirmCodecRevision(f.cell, 'reviewer-a', request('First editor'))
    assert.equal(first.outcome, 'confirmed', JSON.stringify(first))
  } finally { wait.resume() }
  assert.deepEqual(await stale, { outcome: 'invalid', reason: 'stale-base-revision' })
  const [saved] = await pullRevisions(f.cell, root.id)
  assert.equal((saved.fields.값 as Candidates).건명, 'First editor')
  assert.equal(saved.review?.codecApproval?.baseRevision, root.id)
  assert.equal((await pullRevisions(f.cell, root.id)).length, 1)

  const legacy = decode({ id: crypto.randomUUID(), type: '문서 개정', created_at: date, updated_at: date,
    review: { ...root.review, codecApproval: undefined },
    fields: { 원본: 'doc:' + root.id, 이전: 'doc:' + root.id, 차수: 2, 작성자: 'legacy', 타입: type,
      값: root.fields } })
  assert.notEqual(typeof legacy, 'string')
  if (typeof legacy === 'string') throw new Error(legacy)
  // Change a non-money field and bind the legacy review to that snapshot.
  const values = { ...root.fields, 건명: 'Legacy sibling' }
  legacy.fields.값 = values
  legacy.review!.version = await reviewVersion(values)
  assert.equal((await insertDocument(f.cell, legacy)).status, 'inserted')
  assert.equal((await pullRevisions(f.cell, root.id)).length, 2)
})

test('unresolved required invoice references publish nothing on either existing confirmation path', async t => {
  const f = await fixture(t)
  const { 유효기한: _expiry, ...shared } = quote
  const fields = { ...shared, 상태: '발행됨', 청구일: '2026-12-07', 입금기한: '2027-01-31',
    근거견적: 'doc:' + crypto.randomUUID(), 거래근거: 'doc:' + crypto.randomUUID() }
  const values = tradeValues('청구서', fields)
  const evidenceBook: EvidenceBook = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null)
    .map(([key, value]) => [key, ['operator', 'ledger'].map(observer => ({ id: key + ':' + observer, value,
      source: { kind: 'person', original: observer, version: '1', position: key, observedAt: date, recordedAt: date,
        actor: { kind: 'person', id: observer }, observation: { id: observer, controller: observer, path: observer } },
    }))]))
  await assert.rejects(saveDocument('invoice', fields, undefined, { candidate: { evidence: evidenceBook },
    selected: Object.keys(values), individual: [] }), /estimate-reference/)
  assert.ok((await referenceIssues(f.cell, '청구서', fields)).some(issue => issue.field === '근거견적'))
  const v2Invoice = { ...v2, target: { ...v2.target, typeName: '청구서' } }
  assert.equal((await f.call('negotiate_codec_submission', offer([v2Invoice]))).reason, 'no-common-registration')
  assert.equal((await readTypedDocuments(f.cell, '청구서')).documents.length, 0)
})

test('PDF mismatch returns no artifact and preserves the saved total', async () => {
  const guest = await submitGuestCodecDraft(submission())
  const saved = await confirmGuestCodecDraft(guest, evidence({ ...guest, source: 'guest', created_at: '' }, 'independent'),
    Object.keys(tradeValues(type, guest.fields)), [])
  const extracted = '御見積書 件名：P23 견적 取引先：Fixture 有効期限：2027-12-31 No. 品目 数量 単価 JPY 1. Part × 5 ¥ 12000 小計 JPY 60000 消費税 JPY 6000 合計 JPY 66001'
  const outputs: unknown[] = []
  await assert.rejects(async () => outputs.push(await exportQuotePdf(saved, async () => ({
    async compile(copy) {
      assert.deepEqual([copy.subtotal, copy.tax, copy.total], ['60000', '6000', '66000'])
      return new TextEncoder().encode('%PDF-fixture')
    },
    async readText() { return extracted },
  }))), error => error instanceof QuoteExportIssue && error.path === '/pdf/text' && error.code === 'document-values-mismatch')
  assert.equal(outputs.length, 0)
  assert.equal((await getDocument(saved.id))?.review?.fields.합계.value, '66000')
})

if (process.env.KATA_P23_BROWSER_FIXTURES === '1') {
  const { writeFileSync } = await import('node:fs')
  writeFileSync('/tmp/kata-p23-browser-original.json', JSON.stringify(submission()))
  writeFileSync('/tmp/kata-p23-browser-replacement.json', JSON.stringify(submission(quote, 'review')))
}
