import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import 'fake-indexeddb/auto'
import { confirmDraft, listDrafts } from '../server/cell-drafts'
import { findDocument, readTypedDocuments, restoreDocuments } from '../server/cell-documents'
import { addTools } from '../server/cell-mcp'
import { activatePlugin, issuePluginCredential, listPluginAttempts, readPluginScope, registerPlugin } from '../server/cell-plugins'
import { initializeCell, openCell } from '../server/cell-storage'
import { findBuiltinType } from '../src/core/builtin-types'
import { createCellArchive } from '../src/core/cell-archive'
import { codecLossReportSchema, isLossless } from '../src/core/codec-contract'
import { documentExchange, type ExchangeAuthority } from '../src/core/document-exchange'
import { pluginCatalog, reviewChecks } from '../src/core/plugin-store'
import { deviceTransferKey, getDocument, guestExchangeStore, importCellArchive, listDocuments, listRevisionHistory,
  saveDocument, saveRevision, type DocumentRecord } from '../src/core/store'
import { canonicalFields } from '../src/core/sync-documents'
import { provenance, tradeValues, usableTrade, type EvidenceBook } from '../src/core/trade-review'
import { prepareQuoteExport } from '../src/export/quote-export'

const at = '2026-12-05T00:00:00.000Z'
const actor = 'p15-reviewer'
const type = '견적서'
const filename = 'p15-example.xlsx'
const hash = 'a'.repeat(64)
const ids = ['1', '2', '3'].map(n => '15000000-0000-4000-8000-00000000000' + n)
const [normalId, failedId, retryId] = ids
const quote = {
  건명: 'P15 견적', 거래처: 'Fixture buyer', 담당: 'Operator', 유효기한: '2027-01-01',
  상태: '승인', 항목: [{ 품목: 'Part', 수량: 5, 단가: 12000 }], 소비세: 6000, 메모: 'Private',
}
const locations = Object.fromEntries(Object.entries({
  거래처: 'B2', '항목.0.품목': 'B6', '항목.0.수량': 'C6', '항목.0.단가': 'D6',
  소계: 'E11', 소비세: 'E12', 합계: 'E13',
}).map(([field, cells]) => [field, { sheet: '見積書', cells }]))

async function isolatedCell(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const cell = openCell({ LOCAL_CELLS_DB: {
    prepare(sql) { return { bind: (...params: string[]) => ({ sql, params }) } as never },
    async batch(raw) {
      const statements = raw as unknown as { sql: string; params: string[] }[]
      db.exec('BEGIN')
      try {
        const results = statements.map(({ sql, params }) => {
          const statement = db.prepare(sql)
          if (/^\s*SELECT\b|\bRETURNING\b/i.test(sql)) return { success: true, results: statement.all(...params) }
          return { success: true, meta: { changes: Number(statement.run(...params).changes) } }
        })
        db.exec('COMMIT')
        return results
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
  } }, 'local_' + '5'.repeat(48))
  await initializeCell(cell)
  return cell
}

function observations(fields = quote, source: 'file' | 'person' = 'file'): EvidenceBook {
  return Object.fromEntries(Object.entries(tradeValues(type, fields)).map(([field, value]) => [field, [{
    id: source + ':' + field, value, source: {
      kind: source, original: source === 'file' ? filename : 'independent-ledger-review',
      version: source === 'file' ? hash : '1', position: source === 'file' ? '見積書!' + locations[field].cells : field,
      observedAt: at, recordedAt: at, actor: { kind: source === 'file' ? 'plugin' : 'person', id: source },
      observation: { id: source, controller: source, path: source },
    },
  }]]))
}

function localApproval(fields = quote) {
  const evidence = observations(fields)
  const people = observations(fields, 'person')
  for (const field of ['소계', '합계']) evidence[field].push(...people[field])
  return { candidate: { evidence }, selected: Object.keys(evidence), individual: [] }
}

function unknownCoverage(attemptId: string) {
  // Audit projection only. It neither rewrites the v1 wire nor persists a report.
  const report = codecLossReportSchema.parse({
    attemptId, coverage: { checked: [], unassessed: ['조사 범위 미확인'] }, entries: [],
  })
  assert.equal(isLossless(report), false)
  return report
}

async function plugin(t: TestContext) {
  const cell = await isolatedCell(t)
  const { manifest, releaseHash } = pluginCatalog[0]
  const { id } = await registerPlugin(cell, actor, manifest, releaseHash)
  await activatePlugin(cell, actor, id, [...reviewChecks])
  const credential = await issuePluginCredential(cell, actor, id)
  const scope = await readPluginScope(cell, id, credential)
  assert.ok(scope)
  const server = new Server({ name: 'p15-fixture', version: '1' }, { capabilities: { tools: {} } })
  const client = new Client({ name: 'p15-reader', version: '1' })
  addTools(server, cell, { tokenId: scope.tokenId, name: manifest.name }, scope)
  const [local, remote] = InMemoryTransport.createLinkedPair()
  await server.connect(remote)
  await client.connect(local)
  t.after(async () => { await client.close(); await server.close() })
  const run = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args })
  const tools = async () => (await client.listTools()).tools.map(tool => tool.name).sort()
  const registration = async () => (await cell.rows(
    `SELECT * FROM ${cell.table('plugin_registrations')} WHERE id = ?`, [id]))[0]
  const attempt = async (attemptId: string) => (await cell.rows(
    `SELECT * FROM ${cell.table('import_attempts')} WHERE id = ?`, [attemptId]))[0]
  const proposal = (attemptId: string, firstFailure?: string) => ({ input: 'plugin', fields: quote,
    candidate: { evidence: observations(), conversion: { attempt: attemptId, file: filename, hash, locations,
      converter: manifest.id, version: manifest.version, ...(firstFailure ? { firstFailure } : {}) } } })
  return { cell, id, manifest, run, tools, registration, attempt, proposal }
}

async function confirm(f: Awaited<ReturnType<typeof plugin>>, id: string) {
  const draft = (await listDrafts(f.cell)).find(row => row.id === id)
  assert.ok(draft)
  const selected = Object.keys(draft.candidate.evidence)
  const people = observations(quote, 'person')
  const additional = { 소계: people.소계, 합계: people.합계 }
  const args = [f.cell, id, actor, draft.version, selected, [], additional] as const
  const approved = await confirmDraft(...args)
  assert.equal(approved.outcome, 'confirmed')
  assert.deepEqual(await confirmDraft(...args), approved)
  const [count] = await f.cell.rows(`SELECT count(*) AS n FROM ${f.cell.table('documents')} WHERE id = ?`, [id])
  assert.equal(count.n, 1)
  assert.ok(!(await listDrafts(f.cell)).some(row => row.id === id))
  return approved.document!
}

test('01 v1 proposal is unchanged, rejects both lossReport placements, and promotes only once', async t => {
  const f = await plugin(t)
  const registration = await f.registration()
  const args = f.proposal(normalId)
  const wire = JSON.stringify({ tool: 'estimate_propose', arguments: args })
  const allowed = ['estimate_propose', 'record_import_failure']
  assert.deepEqual(await f.tools(), allowed)
  assert.equal(registration.manifest, canonicalFields(f.manifest))
  const lossReport = unknownCoverage(normalId)
  const { candidate } = args
  await assert.rejects(f.run('estimate_propose', { ...args, candidate: { ...candidate, lossReport } }), /Invalid candidate/)
  await assert.rejects(f.run('estimate_propose', { ...args,
    candidate: { ...candidate, conversion: { ...candidate.conversion, lossReport } } }), /Invalid candidate/)
  assert.equal(await f.attempt(normalId), undefined)
  assert.deepEqual(await listDrafts(f.cell), [])
  assert.equal((await f.run('estimate_propose', args)).structuredContent?.draftId, normalId)
  const pending = (await listDrafts(f.cell))[0]
  assert.equal(await findDocument(f.cell, normalId), undefined)
  assert.equal(pending.candidate.conversion?.version, f.manifest.version)
  const stored = await f.attempt(normalId)
  assert.equal((await f.run('estimate_propose', JSON.parse(wire).arguments)).structuredContent?.draftId, normalId)
  assert.deepEqual(await f.attempt(normalId), stored)
  const approved = await confirm(f, normalId)
  assert.equal(approved.review?.approved.actor, actor)
  assert.equal(approved.review?.fields.합계.value, '66000')
  assert.equal(provenance(tradeValues(type, approved.fields), { 합계: approved.review!.fields.합계.evidence })
    .find(row => row.field === '합계')?.issue, undefined)
  assert.equal(JSON.stringify({ tool: 'estimate_propose', arguments: args }), wire)
  assert.deepEqual(await f.registration(), registration)
  assert.deepEqual(await f.tools(), allowed)
  assert.deepEqual(await f.attempt(normalId), stored)
  assert.deepEqual(await findDocument(f.cell, normalId), approved)
})

test('02 same ID with different content conflicts; changed retry preserves the first failed attempt', async t => {
  const f = await plugin(t)
  const failure = { id: failedId, file: filename, hash: 'b'.repeat(64), converter: f.manifest.id,
    version: f.manifest.version, stage: 'extract', reason: '見積書!C6 blank' }
  assert.equal((await f.run('record_import_failure', failure)).structuredContent?.id, failedId)
  const first = await f.attempt(failedId)
  assert.equal((await f.run('record_import_failure', failure)).structuredContent?.id, failedId)
  await assert.rejects(f.run('record_import_failure', { ...failure, reason: 'changed' }), /attempt ID conflict/)
  await assert.rejects(f.run('estimate_propose', f.proposal(failedId, failedId)), /conflicting proposal/)
  const retry = f.proposal(retryId, failedId)
  assert.notEqual(retry.candidate.conversion.hash, failure.hash)
  assert.equal((await f.run('estimate_propose', retry)).structuredContent?.draftId, retryId)
  const saved = await f.attempt(retryId)
  await assert.rejects(f.run('estimate_propose', { ...retry, fields: { ...quote, 메모: 'changed' } }), /conflicting proposal/)
  const approved = await confirm(f, retryId)
  assert.equal(approved.review?.conversion?.firstFailure, failedId)
  assert.equal(approved.review?.conversion?.hash, hash)
  const history = (await listPluginAttempts(f.cell, f.id)).attempts
  assert.deepEqual(history.map(row => [row.id, row.status, row.firstFailure]),
    [[failedId, 'failed', undefined], [retryId, 'confirmed', failedId]])
  assert.equal(history[0].reason, failure.reason)
  assert.equal(await findDocument(f.cell, failedId), undefined)
  assert.deepEqual(await f.attempt(failedId), first)
  assert.deepEqual(await f.attempt(retryId), saved)
  unknownCoverage(failedId)
  unknownCoverage(retryId)
})

test('03 earlier confirmed revision retains approval and stored PDF amounts separately from the transfer loss', async t => {
  const root = await saveDocument('estimate', quote, undefined, localApproval())
  const edited = { ...quote, 항목: [{ 품목: 'Part', 수량: 4, 단가: 12000 }], 소비세: 4800 }
  const first = await saveRevision(root, edited, 'correction', undefined, undefined, localApproval(edited))
  const currentFields = { ...quote, 건명: 'P15 latest' }
  const latest = await saveRevision(first, currentFields, 'correction', undefined, undefined, localApproval(currentFields))
  assert.ok(first.revisionId && latest.revisionId)
  const store = guestExchangeStore()
  const prior = await store.readDocument(root.id, first.revisionId)
  assert.deepEqual(prior, first)
  const pinned = await prepareQuoteExport(prior!)
  assert.deepEqual([pinned.title, pinned.subtotal, pinned.tax, pinned.total], [quote.건명, '48000', '4800', '52800'])
  assert.equal((await getDocument(root.id))?.review?.fields.합계.value, '66000')

  const peerStore = guestExchangeStore('p15-peer')
  const mine = await deviceTransferKey()
  const peer = await deviceTransferKey('p15-peer')
  const keys = new Map([mine, peer].map(entry => [entry.publicKey.address, entry.publicKey]))
  const now = Date.parse(at)
  const authority: ExchangeAuthority = {
    async authorize() {},
    async key(address) { return keys.get(address)! },
    async invite(id) { return (await peerStore.read()).state.invites.find(invite => invite.id === id)! },
    async disclosure(record) { return {
      fields: Object.keys(record.fields).filter(field => field !== '메모'), evidence: Object.keys(record.review!.fields),
    } },
  }
  const sender = documentExchange(store, authority, mine, actor, () => now)
  const receiver = documentExchange(peerStore, authority, peer, 'p15-recipient', () => now)
  await sender.verifyContact(peer.publicKey, peer.publicKey.fingerprint)
  await receiver.verifyContact(mine.publicKey, mine.publicKey.fingerprint)
  const invite = await receiver.issueInvite(mine.publicKey, type, now + 10_000)
  const selected = Object.keys(first.fields).filter(field => field !== '메모')
  const preview = await sender.preview(root.id, first.revisionId, invite, selected)
  assert.equal(preview.localRevision, first.revisionId)
  assert.equal(preview.document.fields.건명, quote.건명)
  assert.deepEqual(preview.document.loss, { excluded: 1, unassessed: ['외부 관측의 독립성은 수신 측에서 검증'] })
  assert.ok(!Object.hasOwn(preview.document, 'lossReport'))
  const file = await sender.seal(root.id, first.revisionId, invite, selected, preview.confirmation)
  assert.equal(await sender.seal(root.id, first.revisionId, invite, selected, preview.confirmation), file)
  assert.deepEqual((await store.read()).state.outgoing[0].document, preview.document)

  const ids = [root.id, first.revisionId, latest.revisionId]
  const records = (await listDocuments()).filter(record => ids.includes(record.id))
  const archive = JSON.stringify(createCellArchive(records))
  const cell = await isolatedCell(t)
  assert.equal((await restoreDocuments(cell, archive)).verified, true)
  const restored = await findDocument(cell, first.revisionId)
  assert.equal(canonicalFields(restored?.review), canonicalFields(first.review))
  assert.deepEqual(restored?.fields.값, first.fields)
  assert.equal(restored?.fields.이전, 'doc:' + root.id)
  assert.deepEqual(await store.readDocument(root.id, first.revisionId), prior)
  assert.equal((await getDocument(root.id))?.revisionId, latest.revisionId)
  unknownCoverage(first.revisionId)
})

test('04 v1 backup restores both stores with original pins, revisions and unknown source', async t => {
  const legacyQuote = { 건명: 'Legacy quote', 거래처: 'Fixture buyer', 담당: 'Operator',
    상태: '승인', 유효기한: '2027-01-01', 항목: [{ 품목: 'Part', 수량: 1, 단가: 1000 }] }
  const legacyInvoice = { 건명: 'Legacy invoice', 거래처: legacyQuote.거래처, 담당: 'Operator', 상태: '발행됨',
    청구일: '2026-12-05', 입금기한: '2027-01-01', 항목: legacyQuote.항목, 근거견적: 'doc:p15-legacy-q' }
  const workOrder = { 제목: 'Legacy work', 담당: 'Operator', 기한: '2027-01-01', 할일: ['Inspect'], 상태: '대기' }
  const rows: DocumentRecord[] = [
    { id: 'p15-legacy-q', type, fields: legacyQuote, typeVersion: 1, createdAt: at, updatedAt: at },
    { id: 'p15-legacy-i', type: '청구서', fields: legacyInvoice, typeVersion: 1, createdAt: at, updatedAt: at },
    { id: 'p15-legacy-w', type: '작업지시', fields: workOrder, typeVersion: 1, createdAt: at, updatedAt: at },
    { id: 'p15-legacy-r', type: '문서 개정', typeVersion: 1, createdAt: at, updatedAt: at, fields: {
      원본: 'doc:p15-legacy-w', 이전: 'doc:p15-legacy-w', 차수: 2, 작성자: 'legacy-editor',
      타입: '작업지시', 값: { ...workOrder, 담당: 'Next operator' },
    } },
  ]
  const relations = [
    { from: 'p15-legacy-i', field: '근거견적', to: 'p15-legacy-q' },
    ...['원본', '이전'].map(field => ({ from: 'p15-legacy-r', field, to: 'p15-legacy-w' })),
  ]
  const archive = JSON.stringify({ format: 'kata-cell', version: 1, documents: rows, relations,
    types: rows.map(row => findBuiltinType(row.type, 1)) })
  const cell = await isolatedCell(t)
  assert.equal((await restoreDocuments(cell, archive)).verified, true)
  assert.deepEqual((await restoreDocuments(cell, archive)).results.map(row => row.status), rows.map(() => 'skipped'))
  assert.equal((await importCellArchive(archive)).inserted.length, rows.length)
  const replay = await importCellArchive(archive)
  assert.equal(replay.verified, true)
  assert.equal(replay.inserted.length, 0)

  const localRows = (await listDocuments()).filter(doc => rows.some(row => row.id === doc.id))
  const cloudRows = await Promise.all(rows.map(async row => {
    const cloud = await findDocument(cell, row.id)
    assert.ok(cloud)
    const { created_at, updated_at, ...document } = cloud
    return { ...document, createdAt: created_at, updatedAt: updated_at }
  }))
  const comparable = (documents: DocumentRecord[]) => documents.map(canonicalFields).sort()
  assert.deepEqual(comparable(localRows), comparable(rows))
  assert.deepEqual(comparable(cloudRows), comparable(rows))
  assert.deepEqual(createCellArchive(localRows).relations.map(canonicalFields).sort(), relations.map(canonicalFields).sort())
  assert.equal((await listRevisionHistory('p15-legacy-w')).revisions[0].id, 'p15-legacy-r')
  for (const record of [...localRows, ...cloudRows]) {
    assert.equal(record.review, undefined)
    unknownCoverage(record.id)
    if (record.type === type || record.type === '청구서') {
      assert.equal(usableTrade(record.type, record.fields, record.review), false)
      assert.equal((await readTypedDocuments(cell, record.type, record.id)).document, null)
    }
  }
})
