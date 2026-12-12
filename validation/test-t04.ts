import { onRequest as logApi } from '../functions/api/_middleware'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LookupValue } from '../src/components/document-lookups'
import { StoredDocumentCard } from '../src/components/work-order'
import { TypeBoard } from '../src/components/type-board'
import { lookupInvoiceSchema } from '../src/core/builtin-types'
import { definitionError } from '../src/core/custom-type'
import { fieldIssues, readDocumentLookups } from '../server/cell-documents'
import { profileStep } from './cpu-profile-probe'
import { activatePlugin, deactivatePlugin, issuePluginCredential, listPluginAttempts, listPlugins, readPluginScope, registerPlugin } from '../server/cell-plugins'
import { pluginCatalog, reviewChecks, validateManifest } from '../src/core/plugin-store'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import 'fake-indexeddb/auto'
import { confirmDraft, listDrafts, listImportFailures, parseCandidate, proposeDraft, recordImportFailure } from '../server/cell-drafts'
import { findDocument, pullDocuments, pullRevisions, pushDocuments, restoreDocuments, readTypedDocuments } from '../server/cell-documents'
import { openCell, initializeCell } from '../server/cell-storage'
import { createCellArchive } from '../src/core/cell-archive'
import {
  cacheDocuments, confirmRevisions, getDocument, importCellArchive, listDocuments, listRevisionHistory, matchEstimate,
  pendingRevisions, saveDocument, saveRevision, searchDocuments, type DocumentRecord,
} from '../src/core/store'
import {
  buildReview, confirmedTrade, draftReviewFields, mergeEvidence, prepareReview, provenance, reviewVersion, tradeValues, validReview,
  type Candidate, type Evidence, type EvidenceBook,
} from '../src/core/trade-review'
import { stable } from '../src/core/trade-review'
import { previousTradeSchemas, type Candidates } from '../src/core/validator'
import { dependencyOrder, type CloudDocument } from '../src/core/sync-documents'

const time = '2026-01-02T00:00:00.000Z'
const hash = 'c'.repeat(64)
const submitter = { tokenId: 'token-1', name: 'Synthetic agent' }
const actor = 'reviewer'
const quote = { 건명: 'Harness trade', 거래처: 'Test buyer', 담당: '担当', 유효기한: '2026-01-20',
  상태: '승인', 항목: [{ 품목: 'Part', 수량: 2, 단가: 500 }], 소비세: 100 }
const invoice = (id: string) => ({
  건명: 'Harness invoice', 거래처: quote.거래처, 담당: quote.담당,
  청구일: '2026-01-02', 입금기한: '2026-01-25', 상태: '발행됨', 항목: quote.항목, 소비세: 100,
  근거견적: 'doc:' + id, 거래근거: 'doc:' + id,
})
const account = () => 'fixture-' + crypto.randomUUID()
const query = { words: '', conditions: [] }

function claim(id: string, value: unknown, overrides: Partial<Evidence['source']> = {}): Evidence {
  return { id, value, source: {
    kind: 'file', original: 'fixture-' + id, version: createHash('sha256').update(id).digest('hex'), position: 'Sheet!A1',
    observedAt: time, recordedAt: time, actor: { kind: 'plugin', id: 'conversion-fixture' },
    observation: { id, controller: 'owner-' + id, path: 'ingest-' + id }, ...overrides,
  } }
}

function sources(type: string, fields: Candidates, scope = crypto.randomUUID().slice(0, 8)): EvidenceBook {
  return Object.fromEntries(Object.entries(tradeValues(type, fields)).map(([key, value]) => [
    key, ['소계', '합계'].includes(key) ? [claim(scope + key + '-a', value), claim(scope + key + '-b', value)]
      : [claim(scope + key + '-a', value)],
  ]))
}

function approved(type: string, fields: Candidates, evidence = sources(type, fields), id = crypto.randomUUID()) {
  return { id, candidate: { evidence }, selected: Object.keys(tradeValues(type, fields)), individual: [] }
}

async function reviewed(type: string, fields: Candidates, id = crypto.randomUUID(), evidence?: EvidenceBook): Promise<CloudDocument> {
  const approval = approved(type, fields, evidence)
  return { id, type, fields, created_at: time, updated_at: time, typeVersion: 2,
    review: buildReview(type, fields, approval.candidate, approval.selected, [], actor, time, await reviewVersion(fields)) }
}

function localToCloud({ id, type, fields, createdAt, updatedAt, review, typeVersion }: DocumentRecord): CloudDocument {
  return { id, type, fields, created_at: createdAt, updated_at: updatedAt, review, typeVersion }
}

function cloudToLocal({ id, type, fields, created_at, updated_at, review, typeVersion }: CloudDocument): DocumentRecord {
  return { id, type, fields, createdAt: created_at, updatedAt: updated_at, review, typeVersion }
}

async function isolatedCell(provision = false) {
  const db = new DatabaseSync(':memory:')
  let fail = false
  const cell = openCell({ LOCAL_CELLS_DB: {
    prepare(sql) { return { bind: (...params: string[]) => ({ sql, params }) } as never },
    async batch(raw) {
      db.exec('BEGIN')
      try {
        const rows = (raw as unknown as { sql: string; params: string[] }[]).map(({ sql, params }) => {
          if (fail && /INSERT INTO .*_relations/.test(sql)) { fail = false; throw new Error('fixture interruption') }
          const statement = db.prepare(sql)
          if (statement.columns().length) return { success: true, results: statement.all(...params) }
          return { success: true, meta: { changes: Number(statement.run(...params).changes) } }
        })
        db.exec('COMMIT')
        return rows
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
  } }, 'local_' + 'f'.repeat(48))
  await initializeCell(cell, provision)
  return { cell, db, interrupt: () => { fail = true } }
}

test('R1 confirmed invoice reopens with item, tax, and calculation evidence; legacy stays unknown', async () => {
  const owner = account()
  const saved = await saveDocument('estimate', quote, owner, approved('견적서', quote))
  const fields = invoice(saved.id)
  const candidate = approved('청구서', fields)
  const missing = { ...candidate.candidate.evidence }
  delete missing.거래처
  await assert.rejects(saveDocument('invoice', fields, owner, { ...candidate, candidate: { evidence: missing } }), /unconfirmed-fields/)
  const cellClaim = claim('cell-quote-claim', fields.항목[0].수량, {
    kind: 'cell', original: saved.id, version: 'base', position: '항목.0.수량',
    observation: saved.review!.fields['항목.0.수량'].evidence[0].source.observation,
  })
  candidate.candidate.evidence['항목.0.수량'] = [cellClaim]
  const result = await saveDocument('invoice', fields, owner, candidate)
  assert.equal((await profileStep('local search', () => searchDocuments({ ...query, words: 'Harness invoice' }, owner))).documents.length, 1)
  const reopened = await getDocument(result.id, owner)
  assert.equal(reopened?.review?.fields.합계.value, '1100')
  assert.equal(reopened?.review?.fields.소비세.value, 100)
  assert.equal(reopened?.review?.fields['항목.0.수량'].evidence[0].source.original, saved.id)
  assert.ok(reopened?.review?.fields.합계.evidence.some(item =>
    item.source.kind === 'calculation' && item.source.inputs?.includes('소비세')))
  await assert.rejects(saveDocument('invoice', fields, owner, { ...candidate, id: crypto.randomUUID(),
    candidate: { evidence: { ...candidate.candidate.evidence, '항목.0.수량': [
      { ...cellClaim, source: { ...cellClaim.source, version: 'missing-revision' } },
    ] } } }), /evidence-reference/)
  const { 소비세: _tax, ...legacy } = quote
  const archive = { format: 'kata-cell', version: 1, types: [previousTradeSchemas[0]], relations: [],
    documents: [{ id: 'legacy', type: '견적서', typeVersion: 1, fields: legacy, createdAt: time, updatedAt: time }] }
  assert.equal((await importCellArchive(JSON.stringify(archive), owner)).verified, true)
  assert.equal((await getDocument('legacy', owner))?.review, undefined)
  assert.ok((await searchDocuments(query, owner)).documents.every(doc => doc.id !== 'legacy'))
})

test('R2 independent claims, copies, unknown lineage, cycles, duplicates, and independent disagreement', () => {
  const value = { 합계: '1100' }
  const a = claim('a', '1100')
  const b = claim('b', '1100')
  assert.equal(provenance(value, { 합계: [a, b] })[0].issue, undefined)
  const copy = claim('copy', '1100', { parents: ['a'] })
  assert.equal(provenance(value, { 합계: [a, copy] })[0].issue, 'independent-sources-required')
  const sameBytes = claim('same-bytes', '1100', { version: a.source.version })
  assert.equal(provenance(value, { 합계: [a, sameBytes] })[0].issue, 'independent-sources-required')
  const sameController = claim('same-controller', '1100', { observation: { id: 'c', controller: 'owner-a', path: 'unique' } })
  assert.equal(provenance(value, { 합계: [a, sameController] })[0].issue, 'independent-sources-required')
  assert.equal(provenance(value, { 합계: [a, claim('missing', '1100', { observation: undefined })] })[0].issue, 'unknown-lineage')
  assert.equal(provenance(value, { 합계: [copy, claim('a', '1100', { parents: ['copy'] })] })[0].issue, 'cyclic-lineage')
  assert.equal(provenance(value, { 합계: [a, a] })[0].issue, 'duplicate-evidence')
  assert.equal(provenance(value, { 합계: [a, claim('b', '1110')] })[0].issue, 'conflicting-values')
  assert.equal(provenance({ 합계: '1110' }, { 합계: [claim('a', '1110'), claim('b', '1110')] })[0].issue, undefined)
})

test('R3 rejects a different trade and permits linked reissue only after cancellation, locally and in D1', async () => {
  const { cell } = await isolatedCell()
  const owner = account()
  const q1 = await saveDocument('estimate', quote, owner, approved('견적서', quote))
  const q2 = await saveDocument('estimate', quote, owner, approved('견적서', quote))
  const good = invoice(q1.id)
  const bad = { ...good, 근거견적: 'doc:' + q2.id }
  await assert.rejects(saveDocument('invoice', bad, owner, approved('청구서', bad)), /different-trade/)
  const original = await saveDocument('invoice', good, owner, approved('청구서', good))
  assert.deepEqual((await pushDocuments(cell, [localToCloud(q1), localToCloud(q2), await reviewed('청구서', bad),
    localToCloud(original)])).map(({ status, reason }) => [status, reason]),
    [['inserted', undefined], ['inserted', undefined], ['rejected', 'different-trade'], ['inserted', undefined]])

  const replacement = { ...good, 원청구: 'doc:' + original.id, 연결사유: 'fixture reissue' }
  const approval = approved('청구서', replacement)
  const proposed = await reviewed('청구서', replacement, approval.id, approval.candidate.evidence)
  await assert.rejects(saveDocument('invoice', replacement, owner, approval), /estimate-cumulative-limit/)
  assert.equal((await pushDocuments(cell, [proposed]))[0].reason, 'estimate-cumulative-limit')
  assert.equal(await getDocument(proposed.id, owner), undefined)
  assert.equal(await findDocument(cell, proposed.id), undefined)

  const cancel = await saveRevision(original, { ...original.fields, 상태: '취소' }, 'request', owner)
  assert.equal(cancel.fields.상태, '취소')
  assert.equal((await getDocument(original.id, owner))?.fields.상태, '발행됨')
  await assert.rejects(saveDocument('invoice', replacement, owner, approval), /estimate-cumulative-limit/)
  const pending = await pendingRevisions(owner)
  assert.equal(pending.length, 1)
  assert.equal((await pushDocuments(cell, pending.map(localToCloud)))[0].status, 'inserted')
  await confirmRevisions(pending, owner)

  const { root, revisions } = await listRevisionHistory(original.id, owner)
  assert.equal(root.fields.상태, '발행됨')
  assert.deepEqual(revisions.map(revision => revision.id), [cancel.revisionId])
  assert.equal((await getDocument(original.id, owner))?.fields.상태, '취소')
  assert.deepEqual((await pullRevisions(cell, original.id)).map(revision => revision.id), [cancel.revisionId])
  assert.equal((await readTypedDocuments(cell, '청구서', original.id)).document, null)

  const evidence = sources('청구서', replacement)
  const position = '항목.0.수량'
  evidence[position] = [claim('cancelled-original-evidence', good.항목[0].수량, {
    kind: 'cell', original: original.id, version: 'base', position,
    observation: original.review!.fields[position].evidence[0].source.observation,
  })]
  const invalidEvidence = approved('청구서', replacement, evidence)
  await assert.rejects(saveDocument('invoice', replacement, owner, invalidEvidence), /cancelled-invoice-reference/)
  const usingCancelled = await reviewed('청구서', replacement, invalidEvidence.id, evidence)
  assert.equal((await pushDocuments(cell, [usingCancelled]))[0].reason, 'cancelled-invoice-reference')

  const reissued = await saveDocument('invoice', replacement, owner, approval)
  assert.equal((await pushDocuments(cell, [proposed]))[0].status, 'inserted')
  for (const document of [await getDocument(reissued.id, owner), (await readTypedDocuments(cell, '청구서', proposed.id)).document]) {
    assert.equal(document?.fields.원청구, 'doc:' + original.id)
    assert.equal(document.fields.근거견적, 'doc:' + q1.id)
    assert.equal(document.fields.거래근거, 'doc:' + q1.id)
    assert.equal(document.review?.fields.합계.value, '1100')
  }
  const historyLink = await cell.rows(
    `SELECT to_doc FROM ${cell.table('relations')} WHERE from_doc = ? AND field = ?`, [proposed.id, '원청구'])
  assert.equal(historyLink.length, 1)
  assert.equal(historyLink[0].to_doc, original.id)

  // An active source invoice blocks reissue even when the two amounts fit the estimate.
  const part = { ...invoice(q2.id), 항목: [{ ...quote.항목[0], 수량: 1 }], 소비세: 50, 연결사유: 'fixture partial bill' }
  const activePart = await saveDocument('invoice', part, owner, approved('청구서', part))
  assert.equal((await pushDocuments(cell, [localToCloud(activePart)]))[0].status, 'inserted')
  const reissuePart = { ...part, 원청구: 'doc:' + activePart.id }
  await assert.rejects(saveDocument('invoice', reissuePart, owner, approved('청구서', reissuePart)), /reissue-original-not-cancelled/)
  assert.equal((await pushDocuments(cell, [await reviewed('청구서', reissuePart)]))[0].reason, 'reissue-original-not-cancelled')
})

test('R4 conversion contract, failed import listing, and new converter version connected to first failure', async () => {
  const { cell } = await isolatedCell()
  const id = crypto.randomUUID()
  const fail = { id, file: 'local-fixture.xlsx', hash, converter: 'fixture-converter', version: '1',
    stage: 'extract', reason: 'mapped cell empty' }
  assert.equal(await recordImportFailure(cell, fail, submitter), id)
  assert.equal(await recordImportFailure(cell, fail, submitter), id)
  assert.equal((await listImportFailures(cell)).length, 1)
  assert.deepEqual(await listDrafts(cell), [])
  const attempt = crypto.randomUUID()
  const evidence = sources('견적서', quote)
  const candidate: Candidate = { evidence, conversion: {
    attempt, file: fail.file, hash, converter: fail.converter, version: '2', firstFailure: id,
    locations: Object.fromEntries(Object.keys(evidence).map(key => [key, { sheet: 'Sheet', cells: 'A1' }])),
  } }
  for (const list of Object.values(evidence)) Object.assign(list[0].source, { original: fail.file, version: fail.hash })
  assert.equal(parseCandidate({ evidence }, '견적서', quote, true), undefined)
  assert.ok(parseCandidate(candidate, '견적서', quote, true))
  await proposeDraft(cell, '견적서', quote, submitter, candidate)
  const [draft] = await listDrafts(cell)
  assert.equal(draft.candidate.conversion?.firstFailure, id)
  const result = await confirmDraft(cell, draft.id, actor, draft.version, Object.keys(evidence), [])
  assert.equal(result.outcome, 'confirmed')
  assert.equal((await findDocument(cell, draft.id))?.review?.conversion?.version, '2')
  assert.equal((await findDocument(cell, draft.id))?.review?.conversion?.firstFailure, id)
  const bill = invoice(draft.id)
  const billSources = sources('청구서', bill)
  const billId = await proposeDraft(cell, '청구서', bill, submitter, { evidence: billSources })
  const [billDraft] = await listDrafts(cell)
  assert.equal((await readTypedDocuments(cell, '청구서', billId)).document, null)
  assert.equal((await confirmDraft(cell, billId, actor, billDraft.version, Object.keys(billSources), [])).outcome, 'confirmed')
  assert.equal((await readTypedDocuments(cell, '청구서', billId)).document?.fields.근거견적, 'doc:' + draft.id)
  assert.equal((await readTypedDocuments(cell, '청구서', billId)).document?.review?.fields.합계.value, '1100')
})

test('Draft review uses the same evidence in the form and isolated cell, with or without individual confirmation', async () => {
  const { cell } = await isolatedCell()
  const type = '견적서'
  const fields = { ...quote, 소비세: 6000, 항목: [{ 품목: 'Part', 수량: 5, 단가: 12000 }] }
  const values = tradeValues(type, fields)
  const selected = Object.keys(values)
  const amounts = ['소계', '합계']
  const evidence = Object.fromEntries(amounts.map(field => [field, [claim(field, values[field])]]))
  const checked = [...selected]
  const revised = (book: EvidenceBook) => ({ ...evidence, ...book })
  const scenarios = [
    { evidence, individual: [], issues: ['unknown-source', 'independent-sources-required'] },
    { evidence, individual: checked, issues: [] },
    { evidence: {}, individual: checked, issues: ['independent-sources-required'] },
    { evidence: {}, additional: evidence, individual: checked, issues: [] },
    { evidence: revised({ 합계: [claim('wrong-total', '66001')] }), individual: checked, issues: ['conflicting-values'] },
    { evidence: revised({ 합계: [claim('copied-by-reviewer', values.합계, {
      observation: { id: actor, controller: actor, path: 'person:' + actor },
    })] }), individual: checked, issues: ['independent-sources-required'] },
    { evidence: revised({ 거래처: [claim('wrong-buyer', 'Other buyer')] }), individual: checked, issues: ['value-mismatch'] },
  ]
  for (const scenario of scenarios) {
    const candidate = { evidence: scenario.evidence }
    const id = await proposeDraft(cell, type, fields, submitter, candidate)
    const pending = (await listDrafts(cell)).find(item => item.id === id)!
    const reviewedFields = draftReviewFields(pending.type, pending.fields, pending.candidate)
    const additional = scenario.additional ?? {}
    const preview = prepareReview(pending.type, reviewedFields,
      { ...pending.candidate, evidence: mergeEvidence(pending.candidate.evidence, additional) },
      selected, scenario.individual, actor, time, await reviewVersion(reviewedFields))
    assert.deepEqual([...new Set(preview.issues.map(item => item.code))].sort(), [...scenario.issues].sort())
    const result = await confirmDraft(cell, id, actor, pending.version, selected, scenario.individual, additional)
    if (preview.issues.length) {
      assert.equal(result.outcome, 'invalid')
      assert.deepEqual(result.issues, preview.issues)
      assert.equal(await findDocument(cell, id), undefined)
      assert.ok((await listDrafts(cell)).some(item => item.id === id))
      continue
    }
    assert.equal(result.outcome, 'confirmed')
    const saved = await findDocument(cell, id)
    assert.ok(validReview(saved?.review, values))
    assert.ok(confirmedTrade(type, fields, saved.review))
    assert.deepEqual(saved.review.fields.합계.evidence.map(item => item.source.kind), ['file', 'person', 'calculation'])
    assert.equal(saved.review.fields.합계.value, '66000')
    assert.equal((await listDrafts(cell)).some(item => item.id === id), false)
  }
})

test('Derived amounts require a re-entry and reviewed item inputs to count the calculation', async () => {
  const { cell } = await isolatedCell()
  const type = '견적서'
  const values = tradeValues(type, quote)
  const selected = Object.keys(values)
  const reentered = { 소계: '1000', 합계: '1100' }
  const candidate = { evidence: {} }
  const id = await proposeDraft(cell, type, quote, submitter, candidate)
  const [draft] = await listDrafts(cell)

  for (const input of ['항목.0.품목', '항목.0.수량', '항목.0.단가']) {
    const someChecked = selected.filter(field => field !== input)
    const result = await confirmDraft(cell, id, actor, draft.version, selected, someChecked, {}, reentered)
    assert.equal(result.outcome, 'invalid')
    assert.deepEqual(result.issues, [
      { field: input, code: 'unknown-source' },
      { field: '소계', code: 'independent-sources-required' },
      { field: '합계', code: 'independent-sources-required' },
    ])
  }
  const mismatch = await confirmDraft(cell, id, actor, draft.version, selected, selected, {}, { ...reentered, 합계: '1101' })
  assert.equal(mismatch.outcome, 'invalid')
  assert.deepEqual(mismatch.issues, [{ field: '합계', code: 'conflicting-values' }])
  assert.equal(await findDocument(cell, id), undefined)

  const result = await confirmDraft(cell, id, actor, draft.version, selected, selected, {}, reentered)
  assert.equal(result.outcome, 'confirmed')
  const saved = await findDocument(cell, id)
  assert.ok(validReview(saved?.review, values))
  assert.deepEqual(saved.review.fields.합계.evidence.map(item => item.source.kind), ['person', 'calculation'])
  const incomplete = structuredClone(saved.review)
  delete incomplete.fields['항목.0.품목']
  assert.equal(validReview(incomplete, values), false)
  const ordinaryCheck = structuredClone(saved.review)
  ordinaryCheck.fields.합계.evidence[0].source.position = '합계'
  assert.equal(validReview(ordinaryCheck, values), false)
})

test('R5 stale version and confusable candidate stay pending; only changed values require new confirmation', async () => {
  const { cell } = await isolatedCell()
  const wrong = { ...quote, 거래처: '0saka' }
  const id = await proposeDraft(cell, '견적서', wrong, submitter, { evidence: sources('견적서', quote) })
  const [draft] = await listDrafts(cell)
  const draftsTable = cell.table('drafts')
  await cell.batch([{ sql: `UPDATE ${draftsTable} SET fields = json_set(fields, '$.fields.메모', ?) WHERE id = ?`,
    params: ['changed after display', id] }])
  assert.equal((await confirmDraft(cell, id, actor, draft.version, Object.keys(tradeValues('견적서', wrong)), [])).reason,
    'stale-confirmation')
  const [changedDraft] = await listDrafts(cell)
  assert.equal((await confirmDraft(cell, id, actor, changedDraft.version, Object.keys(tradeValues('견적서', wrong)), [])).reason,
    'unconfirmed-fields')
  assert.equal((await readTypedDocuments(cell, '견적서', id)).document, null)
  const owner = account()
  await assert.rejects(saveDocument('estimate', quote, owner), /unconfirmed/)
  const q = await saveDocument('estimate', quote, owner, approved('견적서', quote))
  const working = { ...quote, 상태: '작성중' }
  await saveDocument('estimate', working, owner, approved('견적서', working))
  assert.equal(matchEstimate(await listDocuments(owner), 'Harness trade')?.id, q.id)
  const changed = { ...quote, 거래처: 'Confirmed replacement' }
  const automatic = await saveRevision(q, changed, undefined, owner, undefined, {
    candidate: { evidence: {} }, selected: ['거래처'], individual: ['거래처'],
  })
  assert.equal(automatic.review?.fields.합계.at, q.review?.fields.합계.at)
  assert.equal(automatic.review?.fields.거래처.value, changed.거래처)
  assert.equal((await getDocument(q.id, owner))?.fields.거래처, quote.거래처)
  assert.equal((await searchDocuments({ ...query, words: changed.거래처 }, owner)).documents.length, 0)
  await confirmRevisions(await pendingRevisions(owner), owner)
  assert.equal((await getDocument(q.id, owner))?.fields.거래처, changed.거래처)
  assert.equal((await searchDocuments({ ...query, words: changed.거래처 }, owner)).documents.length, 1)
})

test('R6 D1 transaction interruption rolls back promotion, and identical backup restores to a blank local cell', async () => {
  const { cell, interrupt } = await isolatedCell()
  const q = await reviewed('견적서', quote)
  assert.equal((await pushDocuments(cell, [q]))[0].status, 'inserted')
  assert.equal((await pushDocuments(cell, [q]))[0].status, 'skipped')
  assert.equal((await pushDocuments(cell, [{ ...q, fields: { ...q.fields, 메모: 'different' } }]))[0].status, 'conflict')
  const fields = invoice(q.id)
  const evidence = sources('청구서', fields)
  const id = crypto.randomUUID()
  await proposeDraft(cell, '청구서', fields, submitter, { evidence }, id)
  assert.equal(await proposeDraft(cell, '청구서', fields, submitter, { evidence }, id), id)
  await assert.rejects(proposeDraft(cell, '청구서', { ...fields, 메모: 'different' }, submitter, { evidence }, id), /conflict/)
  const [draft] = await listDrafts(cell)
  interrupt()
  await assert.rejects(confirmDraft(cell, id, actor, draft.version, Object.keys(evidence), []), /interruption/)
  assert.equal(await findDocument(cell, id), undefined)
  assert.equal((await listDrafts(cell)).length, 1)
  const result = await confirmDraft(cell, id, actor, draft.version, Object.keys(evidence), [])
  assert.equal(result.outcome, 'confirmed')
  assert.equal((await confirmDraft(cell, id, actor, draft.version, Object.keys(evidence), [])).outcome, 'confirmed')
  if (!result.document) throw new Error('Invoice was not stored')
  const records = [q, result.document].map(cloudToLocal)
  const owner = account()
  await cacheDocuments(owner, records)
  await saveRevision(records[1], { ...fields, 메모: 'Retained revision' }, undefined, owner)
  const backup = createCellArchive(await listDocuments(owner))
  const empty = account()
  const restored = await importCellArchive(JSON.stringify(backup), empty)
  assert.deepEqual(restored.failures, [])
  assert.equal(restored.verified, true)
  assert.equal(restored.inserted.length, 3)
  const replay = await importCellArchive(JSON.stringify(backup), empty)
  assert.equal(replay.verified, true)
  assert.equal(replay.inserted.length, 0)
  const comparable = (archive: ReturnType<typeof createCellArchive>) =>
    [archive.documents, archive.types, archive.relations].map(rows => rows.map(stable).sort())
  assert.deepEqual(comparable(createCellArchive(await listDocuments(empty))), comparable(backup))
  const destination = await isolatedCell()
  const mirrored = await restoreDocuments(destination.cell, JSON.stringify(backup))
  assert.equal(mirrored.verified, true)
  assert.deepEqual(mirrored.results.map(row => row.status), ['inserted', 'inserted', 'inserted'])
  assert.deepEqual((await restoreDocuments(destination.cell, JSON.stringify(backup))).results.map(row => row.status),
    ['skipped', 'skipped', 'skipped'])
  const quoteOnly = await isolatedCell()
  const ordered = dependencyOrder((await listDocuments(empty)).map(localToCloud))
  const [sourceQuote, sourceInvoice, revision] = ordered
  await pushDocuments(quoteOnly.cell, [sourceQuote, sourceInvoice])
  quoteOnly.interrupt()
  await assert.rejects(pushDocuments(quoteOnly.cell, [revision]), /interruption/)
  assert.equal((await pullRevisions(quoteOnly.cell)).length, 0)
  assert.equal((await pushDocuments(quoteOnly.cell, [revision]))[0].status, 'inserted')
  assert.equal((await pushDocuments(quoteOnly.cell, [revision]))[0].status, 'skipped')
  const restoredCloud = new Map([...await pullDocuments(destination.cell), ...await pullRevisions(destination.cell)]
    .map(document => [document.id, cloudToLocal(document)]))
  assert.deepEqual(comparable(createCellArchive([...restoredCloud.values()])), comparable(backup))
  assert.ok(confirmedTrade('청구서', result.document.fields, result.document.review))
})

test('MCP agent proposals stay pending and cannot use the registered plugin tools', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { Server } = await import('@modelcontextprotocol/sdk/server/index.js')
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js')
  const { addTools } = await import('../server/cell-mcp')
  const { cell } = await isolatedCell()
  const server = new Server({ name: 't04-fixture', version: '1' }, { capabilities: { tools: {} } })
  addTools(server, cell, submitter)
  const client = new Client({ name: 't04-test', version: '1' })
  const [local, remote] = InMemoryTransport.createLinkedPair()
  await server.connect(remote)
  await client.connect(local)
  try {
    const tool = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args })
    assert.ok(!(await client.listTools()).tools.some(item => item.name === 'record_import_failure'))
    const fail = { id: crypto.randomUUID(), file: 'fixture.xlsx', hash, stage: 'extract', reason: 'missing input',
      converter: 'fixture', version: '1' }
    await assert.rejects(tool('record_import_failure', fail))
    const invalid = await tool('estimate_propose', { fields: quote, input: 'plugin' }).catch(() => undefined)
    assert.ok(!invalid || invalid.isError)
    const proposalId = crypto.randomUUID()
    assert.equal((await profileStep('MCP estimate_propose', () => tool('estimate_propose', { fields: quote, proposalId }))).structuredContent?.draftId, proposalId)
    assert.equal((await profileStep('MCP estimate_read', () => tool('estimate_read', { id: proposalId }))).structuredContent?.document, null)
    assert.equal((await profileStep('MCP estimate_validate', () => tool('estimate_validate', { fields: quote }))).structuredContent?.valid, true)
    assert.equal((await listDrafts(cell)).length, 1)
    assert.equal((await listImportFailures(cell)).length, 0)
  } finally { await client.close(); await server.close() }
})

test('Existing rule-based inputs and local work-order indexing still run after review', async () => {
  const { ruleBasedCodec } = await import('../src/core/codec')
  const { extractEstimate } = await import('../src/core/estimate-codec')
  const { firstExample } = await import('../src/core/work-order-examples')
  const { workOrderSchema, validate } = await import('../src/core/validator')
  const fields = ruleBasedCodec.extract(firstExample, 2026)
  assert.deepEqual(validate(workOrderSchema.fields, fields), [])
  assert.equal(typeof extractEstimate('견적 항목: 부품 2개 × 500엔', 2026), 'object')
  const record = await saveDocument('workOrder', fields, undefined, { candidate: { evidence: {} }, selected: [], individual: [] })
  assert.ok((await searchDocuments(query)).documents.some(row => row.id === record.id))
})

test('Review disclosure displays legacy unknown and confirmed amount evidence', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { SavedTradeSources } = await import('../src/components/trade-review')
  const document = await reviewed('청구서', invoice('quote'))
  const props = { type: document.type, fields: document.fields, locale: 'ko' as const }
  const confirmed = renderToStaticMarkup(createElement(SavedTradeSources, { ...props, review: document.review }))
  assert.match(confirmed, /합계.*1100/)
  assert.match(confirmed, /kata-jpy-items/)
  assert.match(renderToStaticMarkup(createElement(SavedTradeSources, props)), /미상/)
})

test('Version-1 backup is restored as unknown and cannot supply a new confirmed invoice', async () => {
  const { cell } = await isolatedCell()
  const { 소비세: _tax, ...legacy } = quote
  const archive = { format: 'kata-cell', version: 1, types: [previousTradeSchemas[0]], relations: [],
    documents: [{ id: 'legacy-quote', type: '견적서', typeVersion: 1, fields: legacy, createdAt: time, updatedAt: time }] }
  assert.equal((await restoreDocuments(cell, JSON.stringify(archive))).verified, true)
  assert.equal((await findDocument(cell, 'legacy-quote'))?.review, undefined)
  assert.equal((await readTypedDocuments(cell, '견적서', 'legacy-quote')).document, null)
  assert.equal((await pushDocuments(cell, [await reviewed('청구서', invoice('legacy-quote'))]))[0].reason, 'estimate-unconfirmed')
})

test('TypeBoard excludes restored unconfirmed quotes from the unfiltered list and lanes', async () => {
  const { cell } = await isolatedCell()
  const typeName = '견적서'
  const { 소비세: _tax, ...legacy } = { ...quote, 건명: 'Restored unconfirmed quote' }
  const archive = { format: 'kata-cell', version: 1, types: [previousTradeSchemas[0]], relations: [],
    documents: [{ id: 'legacy-quote', type: typeName, typeVersion: 1, fields: legacy, createdAt: time, updatedAt: time }] }
  assert.equal((await restoreDocuments(cell, JSON.stringify(archive))).verified, true)
  const confirmed = await reviewed(typeName, { ...quote, 건명: 'Confirmed board quote' })
  assert.equal((await pushDocuments(cell, [confirmed]))[0].status, 'inserted')
  const records = (await pullDocuments(cell)).map(({ created_at, updated_at, ...record }) =>
    ({ ...record, createdAt: created_at, updatedAt: updated_at }))
  assert.equal(records.length, 2)
  assert.equal(records.find(record => record.id === 'legacy-quote')?.typeVersion, 1)
  assert.equal(records.find(record => record.id === 'legacy-quote')?.review, undefined)

  const [{ createElement }, { renderToStaticMarkup }, { TypeBoard }, { requireBuiltinType }] = await Promise.all([
    import('react'), import('react-dom/server'), import('../src/components/type-board'), import('../src/core/builtin-types'),
  ])
  const type = { key: typeName, name: typeName, fields: requireBuiltinType(typeName, 2).fields }
  const noop = () => {}
  for (const board of [false, true]) {
    const html = renderToStaticMarkup(createElement(TypeBoard, {
      active: true, locale: 'ko', type, types: [type], board, records, allRecords: records,
      onBoard: noop, onMap: noop, onType: noop, onClose: noop, onOpen: noop, onSaved: noop,
    }))
    assert.match(html, /Confirmed board quote/)
    assert.doesNotMatch(html, /Restored unconfirmed quote/)
  }
})

test('Plugin manifests reject ranges, underdeclared connections, missing fields, duplicates and limits', () => {
  const { manifest } = pluginCatalog[0]
  assert.deepEqual(validateManifest(manifest), { manifest })
  for (const version of ['latest', '^0.3.2', '>=0.3.2', '0.3.x']) {
    assert.deepEqual(validateManifest({ ...manifest, version }), { issue: 'release' })
  }
  assert.deepEqual(validateManifest({ ...manifest, name: 'x'.repeat(81) }), { issue: 'release' })
  assert.deepEqual(validateManifest({ ...manifest, name: '한'.repeat(6000) }), { issue: 'manifest-size' })
  assert.deepEqual(validateManifest({ ...manifest, targetTypes: undefined }), { issue: 'types' })
  assert.deepEqual(validateManifest({ ...manifest, inputFormats: [...manifest.inputFormats, ...manifest.inputFormats] }), { issue: 'formats' })
  assert.deepEqual(validateManifest(manifest, [{ kind: 'local-llm', id: 'ollama' }]), { issue: 'undeclared-connection' })
  const { requiredConnections: _missing, ...incomplete } = manifest
  assert.deepEqual(validateManifest(incomplete), { issue: 'manifest-fields' })
})

test('P1-2 exact registration reuses one row and rejects conflicting or unapproved declarations', async () => {
  const { cell } = await isolatedCell()
  const { manifest, releaseHash, descriptor } = pluginCatalog[0]
  const register = (input = manifest, hash = releaseHash, connections?: unknown, declaration: unknown = descriptor) =>
    registerPlugin(cell, actor, input, hash, connections, declaration)
  const [first, second] = await Promise.all([register(), register()])
  assert.equal(first.id, second.id)
  assert.equal(first.cellId, cell.id)
  assert.deepEqual(first.descriptor, descriptor)
  assert.deepEqual((await registerPlugin(cell, actor, manifest, releaseHash)).descriptor, descriptor)
  assert.deepEqual((await listPlugins(cell)).registrations.map(row => row.id), [first.id])

  await assert.rejects(register(manifest, 'a'.repeat(64)), /release-conflict/)
  await assert.rejects(register({ ...manifest, name: 'Changed declaration' }), /release-conflict/)
  await assert.rejects(register(manifest, releaseHash, [], { ...descriptor, codecId: 'other-codec' }), /release-conflict/)
  await assert.rejects(register(manifest, releaseHash, [], { ...descriptor, permissions: { ...descriptor.permissions,
    tools: [...descriptor.permissions.tools, 'invoice_propose'] } }), /release-conflict/)
  await assert.rejects(register({ ...manifest, version: '^0.3.2' }), /release/)
  await assert.rejects(register(manifest, releaseHash, [], { ...descriptor, version: '^0.3.2' }), /invalid-descriptor/)
  await assert.rejects(register(manifest, releaseHash, [], { ...descriptor, descriptorVersion: 2 }), /invalid-descriptor/)
  await assert.rejects(register({ ...manifest, requiredContract: { ...manifest.requiredContract, version: 2 } }), /unsupported-contract/)
  await assert.rejects(register(manifest, releaseHash, [{ kind: 'external-api', id: 'fixture' }]), /undeclared-connection/)
  assert.deepEqual((await listPlugins(cell)).registrations.map(row => [row.id, row.active]), [[first.id, false]])
  await assert.rejects(issuePluginCredential(cell, actor, first.id), /registration-inactive/)
  const table = cell.table('types')
  const [stored] = await cell.rows(`SELECT schema FROM ${table} WHERE name=? AND version=2`, ['견적서'])
  const setSchema = (schema: string) => cell.batch([{ sql: `UPDATE ${table} SET schema=? WHERE name=? AND version=2`,
    params: [schema, '견적서'] }])
  await setSchema('{}')
  await assert.rejects(activatePlugin(cell, actor, first.id, [...reviewChecks]), /incompatible-target-type/)
  await setSchema(String(stored.schema))
  await activatePlugin(cell, actor, first.id, [...reviewChecks])
  const credential = await issuePluginCredential(cell, actor, first.id)
  assert.ok(await readPluginScope(cell, first.id, credential))
  await setSchema('{}')
  await assert.rejects(issuePluginCredential(cell, actor, first.id), /registration-inactive/)
  assert.equal(await readPluginScope(cell, first.id, credential), undefined)
})

test('Registered plugin scopes proposal and failure, keeps linked history and stops stale writes after deactivation', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { Server } = await import('@modelcontextprotocol/sdk/server/index.js')
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js')
  const { addTools } = await import('../server/cell-mcp')
  const { cell } = await isolatedCell()
  const { cell: anotherCell } = await isolatedCell()
  const { manifest, releaseHash } = pluginCatalog[0]
  await assert.rejects(registerPlugin(cell, actor, { ...manifest, requiredContract: { ...manifest.requiredContract, version: 2 } }, releaseHash))
  await assert.rejects(registerPlugin(cell, actor, manifest, 'e'.repeat(64)))
  const registration = await registerPlugin(cell, actor, manifest, releaseHash)
  assert.equal(registration.active, false)
  assert.equal(registration.cellId, cell.id)
  assert.equal(registration.registeredBy, actor)
  assert.equal((await registerPlugin(cell, actor, manifest, releaseHash)).id, registration.id)
  assert.equal((await listPlugins(cell)).registrations.length, 1)
  assert.equal((await listPlugins(anotherCell)).registrations.length, 0)
  await assert.rejects(issuePluginCredential(cell, actor, registration.id), /inactive/)
  await assert.rejects(activatePlugin(cell, actor, registration.id, reviewChecks.slice(0, 3)), /incomplete/)
  assert.equal((await activatePlugin(cell, actor, registration.id, [...reviewChecks])).active, true)
  const revoked = await issuePluginCredential(cell, actor, registration.id)
  const credential = await issuePluginCredential(cell, actor, registration.id)
  assert.equal(await readPluginScope(cell, registration.id, revoked), undefined)
  assert.equal(await readPluginScope(anotherCell, registration.id, credential), undefined)
  const scope = await readPluginScope(cell, registration.id, credential)
  assert.ok(scope)
  const server = new Server({ name: 'store-fixture', version: '1' }, { capabilities: { tools: {} } })
  addTools(server, cell, { tokenId: scope.tokenId, name: manifest.name }, scope)
  const client = new Client({ name: 'store-test', version: '1' })
  const [local, remote] = InMemoryTransport.createLinkedPair()
  await server.connect(remote)
  await client.connect(local)
  try {
    const tool = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args })
    assert.deepEqual((await client.listTools()).tools.map(item => item.name).sort(), ['estimate_propose', 'record_import_failure'])
    const first = { id: crypto.randomUUID(), file: 'fixture.xlsx', hash, stage: 'extract', reason: 'Sheet!C6 blank',
      converter: manifest.id, version: manifest.version }
    await assert.rejects(tool('estimate_read', {}))
    await assert.rejects(tool('invoice_propose', {}))
    await assert.rejects(tool('estimate_propose', { input: 'agent', fields: quote }))
    await assert.rejects(tool('record_import_failure', { ...first, version: '0.3.1' }))
    assert.equal((await tool('record_import_failure', first)).structuredContent?.id, first.id)
    const proposalId = crypto.randomUUID()
    const version = 'e'.repeat(64)
    const values = tradeValues('견적서', quote)
    const locations = Object.fromEntries(Object.keys(values).map(key => [key, { sheet: 'Sheet', cells: 'A1' }]))
    const evidence = Object.fromEntries(Object.entries(values).map(([key, value]) =>
      [key, [claim('xlsx-' + key, value, { original: first.file, version })]]))
    const args = { input: 'plugin', proposalId, fields: quote, candidate: {
      evidence, conversion: { converter: first.converter, version: first.version, file: first.file, hash: version,
        attempt: proposalId, locations, firstFailure: first.id },
    } }
    const lossReport = { attemptId: proposalId, coverage: { checked: [], unassessed: ['formula not examined'] }, entries: [] }
    assert.deepEqual(validateManifest({ ...manifest, lossReport }), { issue: 'manifest-fields' })
    await assert.rejects(tool('record_import_failure', { ...first, lossReport }), /Unexpected plugin argument/)
    await assert.rejects(tool('estimate_propose', { ...args, lossReport }), /Unexpected plugin argument/)
    await assert.rejects(tool('estimate_propose', { ...args, candidate: { ...args.candidate, lossReport } }), /Invalid candidate/)
    await assert.rejects(tool('estimate_propose', { ...args, candidate: {
      ...args.candidate, conversion: { ...args.candidate.conversion, lossReport },
    } }), /Invalid candidate/)
    assert.deepEqual(await listDrafts(cell), [])
    await assert.rejects(tool('estimate_propose', { ...args, candidate: {
      ...args.candidate, conversion: { ...args.candidate.conversion, converter: 'wrong-tool' },
    } }))
    const stored = await tool('estimate_propose', args)
    assert.equal(stored.structuredContent?.draftId, proposalId)
    assert.equal((await tool('estimate_propose', args)).structuredContent?.draftId, proposalId)
    assert.equal(await findDocument(cell, proposalId), undefined)
    const history = (await listPluginAttempts(cell, registration.id)).attempts
    assert.equal(history.find(item => item.id === first.id)?.reason, first.reason)
    assert.equal(history.find(item => item.id === proposalId)?.firstFailure, first.id)
    const row = (await listDrafts(cell))[0]
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { createElement } = await import('react')
    const { PluginManifestDetails } = await import('../src/components/plugin-store')
    const { DraftSourceComparison } = await import('../src/components/cell-management')
    assert.match(renderToStaticMarkup(createElement(PluginManifestDetails, { manifest, locale: 'ko' })), /견적서 v2.*kata-mcp-import@1.*없음/)
    const comparison = renderToStaticMarkup(createElement(DraftSourceComparison, { draft: row, locale: 'ko' }))
    assert.match(comparison, /원본 관측값.*후보값.*Sheet!A1/)
    assert.equal((await confirmDraft(cell, row.id, actor, row.version, Object.keys(evidence), [])).outcome, 'invalid')
    const second = Object.fromEntries(['소계', '합계'].map(key => [key, [claim('second-' + key, values[key])]]))
    assert.equal((await confirmDraft(cell, row.id, actor, row.version, Object.keys(evidence), [], second)).outcome, 'confirmed')
    await deactivatePlugin(cell, actor, registration.id)
    assert.equal(await readPluginScope(cell, registration.id, credential), undefined)
    assert.deepEqual((await client.listTools()).tools, [])
    await assert.rejects(issuePluginCredential(cell, actor, registration.id), /registration-inactive/)
    await assert.rejects(tool('record_import_failure', { ...first, id: crypto.randomUUID() }), /Tool unavailable/)
    const refused = crypto.randomUUID()
    await assert.rejects(tool('estimate_propose', { ...args, proposalId: refused,
      candidate: { ...args.candidate, conversion: { ...args.candidate.conversion, attempt: refused } },
    }))
    assert.equal((await listPluginAttempts(cell, registration.id)).attempts.length, 2)
    assert.equal((await findDocument(cell, proposalId))?.id, proposalId)
  } finally { await client.close(); await server.close() }
})

test('P1-3 audits XLSX normal, empty cell, and retry against the registered v1 MCP path', async () => {
  const { Server } = await import('@modelcontextprotocol/sdk/server/index.js')
  const { WebStandardStreamableHTTPServerTransport } = await import('@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js')
  const { addTools } = await import('../server/cell-mcp')
  const { readFile, writeFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const { cell } = await isolatedCell()
  const { manifest, releaseHash } = pluginCatalog[0]
  const registration = await registerPlugin(cell, actor, manifest, releaseHash)
  await activatePlugin(cell, actor, registration.id, [...reviewChecks])
  const credential = await issuePluginCredential(cell, actor, registration.id)
  const scope = await readPluginScope(cell, registration.id, credential)
  assert.ok(scope)
  const request = async (method: string, params?: unknown) => {
    const server = new Server({ name: 'p13-fixture', version: '1' }, { capabilities: { tools: {} } })
    addTools(server, cell, { tokenId: scope.tokenId, name: manifest.name }, scope)
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
    await server.connect(transport)
    try {
      const bytes = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }))
      const response = await transport.handleRequest(new Request('http://localhost/mcp', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: bytes,
      }))
      const body = await response.json()
      return { sha256: createHash('sha256').update(bytes).digest('hex'), status: response.status, body }
    } finally {
      await server.close()
    }
  }
  const toolList = await request('tools/list')
  assert.deepEqual(toolList.body.result.tools.map((tool: {name: string}) => tool.name).sort(),
    ['estimate_propose', 'record_import_failure'])

  const itemNames = ['A', 'B', 'C', 'D', 'E'].map(suffix => '保守作業' + suffix)
  const expectedFields = {
    건명: '감사 견적', 담당: '테스트', 유효기한: '2026-12-31', 상태: '승인',
    거래처: '株式会社サンプル', 소비세: 6000, 항목: itemNames.map(품목 => ({ 품목, 수량: 1, 단가: 12000 })),
  }
  const observations = [
    ['거래처', 'B2', '株式会社サンプル'], ['소계', 'E11', '60000'],
    ['소비세', 'E12', 6000], ['합계', 'E13', '66000'],
    ...itemNames.flatMap((name, i) => [
      [`항목.${i}.품목`, 'B' + (6 + i), name], [`항목.${i}.수량`, 'C' + (6 + i), 1], [`항목.${i}.단가`, 'D' + (6 + i), 12000],
    ]),
  ] as [string, string, string | number][]
  const fileHash = 'ff915f2227182aada1d43cd370306d7f8519c4870e5bfb10913f1b6e7f28a946'
  const blankHash = '65c3ab4acc6c11c4fb578efe2e78ad2d81a0153722961076799a60ef6f669c50'
  const reason = '数量が空または無効 (見積書!C6)'
  const first = '13000000-0000-4000-8000-000000000001'
  const normal = '13000000-0000-4000-8000-000000000002'
  const retry = '13000000-0000-4000-8000-000000000003'
  const file = 'estimate.xlsx'
  const source = { converter: manifest.id, version: manifest.version, file }
  const locations = Object.fromEntries(observations.map(([field, cells]) => [field, { sheet: '見積書', cells }]))
  const evidence = Object.fromEntries(observations.map(([field, cells, value]) => [
    field, [claim(field, value, { original: file, version: fileHash, position: '見積書!' + cells,
      observation: { id: 'xlsx:' + fileHash, controller: 'file:' + file, path: manifest.id + '/' + manifest.version } })],
  ]))
  const proposal = (id: string, firstFailure?: string) => ({ tool: 'estimate_propose', arguments: {
    input: 'plugin', fields: expectedFields, candidate: { evidence, conversion: {
      ...source, attempt: id, hash: fileHash, locations, ...(firstFailure ? { firstFailure } : {}),
    } },
  } })
  type ToolCall = { tool: string; arguments: Record<string, unknown> }
  const replay = []
  async function call(name: string, fallback: ToolCall) {
    const folder = process.env.KATA_P13_XLSX_RESULTS
    const input: ToolCall = folder ? JSON.parse(await readFile(join(folder, name + '.json'), 'utf8')) : fallback
    assert.equal(input.tool, fallback.tool)
    const observed = await request('tools/call', { name: input.tool, arguments: input.arguments })
    const attempts = await listPluginAttempts(cell, registration.id)
    replay.push({ name, ...observed, attempts: attempts.attempts.map(({ at: _at, ...attempt }) => attempt),
      drafts: (await listDrafts(cell)).map(({ id, type, fields, candidate }) => ({ id, type, fields, candidate }))
        .sort((a, b) => a.id.localeCompare(b.id)), documents: (await cell.rows(`SELECT id FROM ${cell.table('documents')}`)).length })
    assert.equal(observed.status, 200)
    return observed.body.result
  }
  assert.deepEqual((await call('failed', { tool: 'record_import_failure', arguments: {
    ...source, id: first, hash: blankHash, reason, stage: 'extract',
  } })).structuredContent, { id: first })
  assert.equal((await listDrafts(cell)).length, 0)
  const [failed] = await listImportFailures(cell)
  assert.equal(failed.hash, blankHash)
  assert.equal(failed.stage, 'extract')
  assert.equal(failed.reason, reason)

  assert.equal((await call('normal', proposal(normal))).structuredContent?.draftId, normal)
  assert.equal((await call('retry', proposal(retry, first))).structuredContent?.draftId, retry)
  const drafts = await listDrafts(cell)
  assert.equal(drafts.length, 2)
  for (const draft of drafts) {
    assert.deepEqual(draft.fields, expectedFields)
    assert.equal(draft.candidate.conversion?.hash, fileHash)
    assert.equal(draft.candidate.conversion?.file, failed.file)
    assert.notEqual(draft.candidate.conversion?.hash, releaseHash)
    assert.deepEqual(draft.candidate.conversion?.locations, locations)
    assert.equal(draft.candidate.conversion?.firstFailure, draft.id === retry ? first : undefined)
    assert.equal(Object.keys(draft.candidate.evidence).length, 19)
    const values = tradeValues('견적서', draft.fields)
    assert.equal(new Set(Object.values(draft.candidate.evidence).map(([entry]) => entry.source.observation?.id)).size, 1)
    for (const [key, cells, value] of observations) {
      assert.equal(values[key], value, key)
      const [observation] = draft.candidate.evidence[key]
      assert.equal(observation.value, value, key)
      assert.equal(observation.source.position, '見積書!' + cells, key)
      assert.equal(observation.source.version, fileHash, key)
    }
  }
  const capture = process.env.KATA_P21_REPLAY
  if (capture) await writeFile(capture, JSON.stringify({ toolList, replay }, null, 2) + '\n')

  const plugins = await import('../server/cell-plugins')
  // The same fixture is replayed with the pre-adapter server for comparison.
  if (!process.env.KATA_P21_BASELINE) {
    const { readPluginAttemptReview } = plugins
    for (const id of [first, normal, retry]) {
      const review = await readPluginAttemptReview(cell, registration.id, id)
      assert.ok(review)
      assert.equal(review.registrationId, registration.id)
      assert.equal(review.attemptId, id)
      assert.equal(review.coverage, 'unassessed')
      assert.equal(review.releaseHash, releaseHash)
      assert.equal(review.fileHash, id === first ? blankHash : fileHash)
      assert.equal(review.firstFailure, id === retry ? first : undefined)
      if (id === first) {
        assert.deepEqual(review.observations, [])
        assert.deepEqual(review.failure, { stage: 'extract', reason })
      } else {
        assert.deepEqual(review.observations.toSorted((a, b) => a.field.localeCompare(b.field)), observations
          .map(([field, cells, value]) => ({ field, position: '見積書!' + cells, value }))
          .sort((a, b) => a.field.localeCompare(b.field)))
      }
    }
    const attempts = cell.table('import_attempts')
    const registrations = cell.table('plugin_registrations')
    const types = cell.table('types')
    const { payload } = (await cell.rows(`SELECT payload FROM ${attempts} WHERE id=?`, [normal]))[0]
    const update = (sql: string, params: string[]) => cell.batch([{ sql, params }])
    const changeAttempt = (encoded: string) => update(`UPDATE ${attempts} SET payload=? WHERE id=?`, [encoded, normal])
    await changeAttempt(String(payload).replace('"type":"견적서"', '"type":"청구서"'))
    assert.equal(await readPluginAttemptReview(cell, registration.id, normal), undefined)
    await changeAttempt(String(payload))
    await update(`UPDATE ${registrations} SET release_hash=? WHERE id=?`, ['0'.repeat(64), registration.id])
    assert.equal(await readPluginAttemptReview(cell, registration.id, normal), undefined)
    await update(`UPDATE ${registrations} SET release_hash=? WHERE id=?`, [releaseHash, registration.id])
    const [type] = await cell.rows(`SELECT schema FROM ${types} WHERE name=? AND version=?`, ['견적서', '2'])
    await update(`UPDATE ${types} SET schema=? WHERE name=? AND version=?`, ['{}', '견적서', '2'])
    assert.equal(await readPluginAttemptReview(cell, registration.id, normal), undefined)
    await update(`UPDATE ${types} SET schema=? WHERE name=? AND version=?`, [String(type.schema), '견적서', '2'])
  }

  const pending = drafts.find(draft => draft.id === normal)!
  const selected = observations.map(([key]) => key)
  assert.equal((await confirmDraft(cell, normal, actor, pending.version, selected, [])).outcome, 'invalid')
  assert.equal(await findDocument(cell, normal), undefined)
  assert.equal((await confirmDraft(cell, normal, actor, pending.version, selected, [], {
    소계: [claim('independent-subtotal', '60000')], 합계: [claim('independent-total', '66000')],
  })).outcome, 'confirmed')
  const bill = { ...invoice(normal), 항목: expectedFields.항목, 소비세: expectedFields.소비세, 거래처: expectedFields.거래처 }
  const billDoc = await reviewed('청구서', bill)
  assert.equal((await pushDocuments(cell, [billDoc]))[0].status, 'inserted')
  const reopened = (await readTypedDocuments(cell, '청구서', billDoc.id)).document
  assert.equal(reopened?.fields.근거견적, 'doc:' + normal)
  assert.equal(reopened?.review?.fields.합계.value, '66000')
})

async function lookupFixture(provision = true) {
  const { cell, db } = await isolatedCell(provision)
  const estimate = { ...quote, 거래처: 'STNet', 항목: [{ 품목: 'Part', 수량: 2, 단가: 4000 }], 소비세: 800 }
  const estimateRecord = await reviewed('견적서', estimate, 'lookup-quote')
  assert.equal((await pushDocuments(cell, [estimateRecord]))[0].status, 'inserted')
  const fields = { ...invoice(estimateRecord.id), 거래처: 'STNet', 항목: estimate.항목, 소비세: 800 }
  const approval = approved('청구서', fields)
  return { cell, db, estimate, estimateRecord, fields, approval }
}

async function confirmLookupInvoice(f: Awaited<ReturnType<typeof lookupFixture>>) {
  const id = await proposeDraft(f.cell, '청구서', f.fields, submitter, f.approval.candidate, f.approval.id)
  const [draft] = await listDrafts(f.cell)
  const result = await confirmDraft(f.cell, id, actor, draft.version, f.approval.selected, [])
  assert.equal(result.outcome, 'confirmed', JSON.stringify(result))
  return result.document
}

test('LOOKUP 1: invoice detail and glass cards display live values with a read-only source label', async t => {
  const f = await lookupFixture()
  const document = await confirmLookupInvoice(f)
  assert.equal(document.typeVersion, 3)
  const detail = (await readTypedDocuments(f.cell, '청구서', document.id)).document
  const cardValues = (await readDocumentLookups(f.cell))[document.id]
  assert.ok(detail && 'lookups' in detail)
  assert.deepEqual(detail.lookups, {
    견적거래처: { state: 'value', value: 'STNet' }, 견적합계: { state: 'value', value: '8800', format: 'yen' },
  })
  assert.deepEqual(cardValues, detail.lookups)
  assert.deepEqual((await readDocumentLookups(f.cell, document.id))[document.id], detail.lookups)
  t.diagnostic(JSON.stringify({ initial: detail.lookups }))
  const record = cloudToLocal(document)
  const labels = { workOrder: '', projectOverview: '', estimate: '', invoice: '청구서', documentView: '', dataView: '',
    passed: '', calculated: '', computedValue: '', expired: '', overdue: '', missingReference: '' }
  const markup = renderToStaticMarkup(createElement(StoredDocumentCard, {
    record, t: labels, lookups: detail.lookups, onEdit: () => undefined,
  }))
  assert.match(markup, /견적거래처<small class="lookup-source">↗ 근거견적<\/small><\/th><td>STNet/)
  assert.match(markup, /견적합계<small class="lookup-source">↗ 근거견적<\/small><\/th><td>¥8,800/)
  assert.doesNotMatch(markup, /<button[^>]*>견적(?:거래처|합계)/)
  const type = { key: '청구서', name: '청구서', fields: lookupInvoiceSchema.fields }
  for (const board of [false, true]) {
    const boardMarkup = renderToStaticMarkup(createElement(TypeBoard, {
      active: true, locale: 'ko', type, types: [type], records: [record], allRecords: [record], board,
      lookupsFor: () => cardValues, onType() {}, onClose() {}, onOpen() {}, onSaved() {}, onBoard() {}, onMap() {},
    }))
    assert.match(boardMarkup, /견적거래처 <b>STNet<\/b>/)
    assert.match(boardMarkup, /견적합계 <b>¥8,800<\/b>/)
  }
  const archive = createCellArchive((await pullDocuments(f.cell)).map(cloudToLocal))
  assert.ok(archive.types.some(schema => schema.type_name === '청구서' && schema.type_version === 3))
  assert.ok(archive.documents.every(doc => !Object.hasOwn(doc.fields, '견적합계')))
  f.db.close()
})

test('LOOKUP 2: a new estimate revision updates the lookup without changing the stored invoice', async t => {
  const f = await lookupFixture()
  const document = await confirmLookupInvoice(f)
  const before = await findDocument(f.cell, document.id)
  const fields = { ...f.estimate, 거래처: 'STNet 개정' }
  const owner = account()
  const root = cloudToLocal(f.estimateRecord)
  await cacheDocuments(owner, [root])
  const approval = approved('견적서', fields)
  await saveRevision(root, fields, undefined, owner, undefined, approval)
  const [revision] = await pendingRevisions(owner)
  const [saved] = await pushDocuments(f.cell, [localToCloud(revision)])
  assert.equal(saved.status, 'inserted', JSON.stringify(saved))
  const values = (await readDocumentLookups(f.cell, document.id))[document.id]
  assert.deepEqual(values.견적거래처, { state: 'value', value: 'STNet 개정' })
  assert.deepEqual(await findDocument(f.cell, document.id), before)
  t.diagnostic(JSON.stringify({ revised: values }))
  f.db.close()
})

test('LOOKUP 3: missing target and removed target field differ from an empty value', async t => {
  const f = await lookupFixture()
  const document = await confirmLookupInvoice(f)
  const table = f.cell.table('types')
  const [row] = await f.cell.rows(`SELECT schema FROM ${table} WHERE name = '견적서' AND version = 2`)
  const schema = JSON.parse(String(row.schema))
  schema.fields = schema.fields.filter((field: { name: string }) => field.name !== '거래처')
  await f.cell.batch([{ sql: `UPDATE ${table} SET schema = ? WHERE name = '견적서' AND version = 2`,
    params: [JSON.stringify(schema)] }])
  const removed = (await readDocumentLookups(f.cell, document.id))[document.id]
  assert.deepEqual(removed.견적거래처, { state: 'missing' })
  assert.deepEqual(removed.견적합계, { state: 'value', value: '8800', format: 'yen' })
  await f.cell.batch([{ sql: `UPDATE ${f.cell.table('documents')} SET fields = json_set(fields, '$.근거견적', ?) WHERE id = ?`,
    params: ['doc:missing-quote', document.id] }])
  const missing = (await readDocumentLookups(f.cell, document.id))[document.id]
  assert.deepEqual(missing, { 견적거래처: { state: 'missing' }, 견적합계: { state: 'missing' } })
  const render = (result: typeof missing[string]) => renderToStaticMarkup(createElement(LookupValue, { result }))
  assert.match(render(missing.견적거래처), /참조 없음/)
  assert.equal(render({ state: 'empty' }), '—')
  t.diagnostic(JSON.stringify({ targetFieldRemoved: removed, missingReference: missing, label: '참조 없음' }))
  f.db.close()
})

test('LOOKUP 4: reinitializing an existing cell leaves its type catalog and invoice untouched', async () => {
  const f = await lookupFixture(false)
  const document = await confirmLookupInvoice(f)
  const sql = `SELECT * FROM ${f.cell.table('types')} ORDER BY name, version`
  const catalog = await f.cell.rows(sql)
  const before = await findDocument(f.cell, document.id)
  await initializeCell(f.cell, true)
  assert.deepEqual(await f.cell.rows(sql), catalog)
  assert.deepEqual(await findDocument(f.cell, document.id), before)
  assert.equal(document.typeVersion, 2)
  assert.deepEqual(await readDocumentLookups(f.cell, document.id), {})
  f.db.close()
})

for (const [label, ref, target, message] of [
  ['unknown ref_field', '없는참조', '거래처', /참조 칸 “없는참조”이\(가\) 없습니다/],
  ['non-ref source', '제목', '거래처', /“제목”은\(는\) 참조\(ref\) 칸이어야 합니다/],
  ['unknown target_field', '근거견적', '없는칸', /가져올 칸 “없는칸”이\(가\) 없습니다/],
] as const) {
  test(`LOOKUP 5: type validation rejects ${label} with a field-specific message`, () => {
    const definition = { key: 'lookup-validation', revision: 1, name: '견적 요약', fields: [
      { name: '제목', type: 'word', required: false }, { name: '근거견적', type: 'ref', required: false },
      { name: '이름', type: 'lookup', required: false, lookup: { ref_field: ref, target_type: '견적서', target_field: target } },
    ] }
    assert.match(definitionError(definition) ?? '', message)
    assert.match(fieldIssues('사용자 정의 타입', { 정의: definition })[0].message, message)
  })
}

test('LOOKUP 6: draft submission rejects supplied lookup values and clean confirmation stores only source fields', async () => {
  const f = await lookupFixture()
  const spoofed = { ...f.fields, 견적거래처: 'spoofed', 견적합계: null }
  assert.deepEqual(fieldIssues('청구서', spoofed).map(issue => [issue.field, issue.code]),
    [['견적거래처', 'read-only'], ['견적합계', 'read-only']])
  await assert.rejects(proposeDraft(f.cell, '청구서', spoofed, submitter,
    f.approval.candidate, f.approval.id), /Lookup fields are read-only/)
  assert.deepEqual(await listDrafts(f.cell), [])
  assert.equal(await findDocument(f.cell, f.approval.id), undefined)
  const document = await confirmLookupInvoice(f)
  const stored = await findDocument(f.cell, document.id)
  assert.ok(stored)
  assert.ok(!Object.hasOwn(stored.fields, '견적거래처') && !Object.hasOwn(stored.fields, '견적합계'))
  f.db.close()
})

test('LOOKUP 1 and 3: a custom lookup follows a typed in-cell reference and detects a removed target field', async () => {
  const { cell, db } = await isolatedCell()
  const definition = { key: 'lookup-target', revision: 1, name: '대상', fields: [
    { name: '표시명', type: 'word', required: false },
  ] }
  const source = { key: 'lookup-source', revision: 1, name: '출처', fields: [
    { name: '대상', type: 'ref', required: true },
    { name: '대상이름', type: 'lookup', glass: true, required: false,
      lookup: { ref_field: '대상', target_type: definition.key, target_field: '표시명' } },
  ] }
  const custom = (id: string, type: string, fields: Candidates) => ({
    id, type, fields, typeVersion: 1, created_at: time, updated_at: time,
  })
  const form = (id: string, schema: unknown) => custom(id, '사용자 정의 타입', { 정의: schema })
  const instance = (id: string, schema: unknown, formId: string, values: Candidates) =>
    custom(id, '사용자 정의 문서', { 타입정의: 'doc:' + formId, 정의: schema, 값: values })
  const target = form('target-type', definition)
  const owner = form('source-type', source)
  const targetDoc = instance('target-doc', definition, target.id, { 표시명: '원본 값' })
  const record = instance('source-doc', source, owner.id, { 대상: 'doc:' + targetDoc.id })
  const saved = await pushDocuments(cell, [target, owner, targetDoc, record])
  assert.deepEqual(saved.map(item => item.status), ['inserted', 'inserted', 'inserted', 'inserted'], JSON.stringify(saved))
  assert.deepEqual((await readDocumentLookups(cell))[record.id], { 대상이름: { state: 'value', value: '원본 값' } })
  const revised = form('revised-target-type', { ...definition, revision: 2, fields: [{ ...definition.fields[0], name: '새이름' }] })
  assert.equal((await pushDocuments(cell, [revised]))[0].status, 'inserted')
  assert.deepEqual((await readDocumentLookups(cell, record.id))[record.id], { 대상이름: { state: 'missing' } })
  db.close()
})

test('board lookup reads more than one previous target batch with a single D1 statement', async t => {
  const { cell, db } = await isolatedCell(true)
  t.after(() => db.close())
  const insert = db.prepare(`INSERT INTO ${cell.table('documents')} VALUES (?, ?, ?, ?, ?, ?)`)
  for (let index = 0; index < 100; index++) {
    insert.run('q-' + index, '견적서', 2, JSON.stringify({ ...quote, 거래처: 'fixture-' + index }), time, time)
    insert.run('i-' + index, '청구서', 3, JSON.stringify(invoice('q-' + index)), time, time)
  }
  insert.run('shared-invoice', '청구서', 3, JSON.stringify(invoice('q-0')), time, time)
  const spy = t.mock.method(console, 'log', () => {})
  const response = await logApi({ request: new Request('https://fixture.invalid/api/documents?lookup=*'),
    next: async () => Response.json(await readDocumentLookups(cell)) })
  const result = await response.json()
  assert.equal(Object.keys(result).length, 101)
  assert.deepEqual(result['i-99'].견적거래처, { state: 'value', value: 'fixture-99' })
  assert.deepEqual(result['shared-invoice'], result['i-0'])
  assert.equal(spy.mock.calls.length, 1)
  assert.equal(JSON.parse(spy.mock.calls[0].arguments[0] as string).db_query_count, 1)
})
