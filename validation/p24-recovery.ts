import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import 'fake-indexeddb/auto'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { addTools } from '../server/cell-mcp'
import { confirmDraft, listDrafts, listImportFailures } from '../server/cell-drafts'
import { findDocument, readTypedDocuments, restoreDocuments } from '../server/cell-documents'
import { activatePlugin, issuePluginCredential, listPluginAttempts, readPluginScope, registerPlugin, type PluginScope } from '../server/cell-plugins'
import { initializeCell, openCell } from '../server/cell-storage'
import { isLossless } from '../src/core/codec-contract'
import { createCellArchive } from '../src/core/cell-archive'
import { findBuiltinType } from '../src/core/builtin-types'
import { pluginCatalog, reviewChecks } from '../src/core/plugin-store'
import { deviceTransferKey, getDocument, guestExchangeStore, importCellArchive, listDocuments, saveDocument, saveRevision, type DocumentRecord } from '../src/core/store'
import { tradeValues, type EvidenceBook } from '../src/core/trade-review'
import { canonicalFields } from '../src/core/sync-documents'
import { readPdfText } from '../src/export/quote-engine'
import { documentExchange, type ExchangeAuthority } from '../src/core/document-exchange'
import { prepareQuoteExport } from '../src/export/quote-export'

const [mode, folder] = process.argv.slice(2)
assert.ok(folder?.startsWith('/tmp/') || folder?.startsWith('/private/tmp/'), 'Use an isolated temporary artifact directory')
const at = '2026-12-07T00:00:00.000Z'
const actor = 'p24-operator'
const type = '견적서'
const { manifest, releaseHash } = pluginCatalog[0]
const [normal, failure, retry] = [1, 2, 3].map(n => '24000000-0000-4000-8000-00000000000' + n)
const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
const fields = { 건명: 'P24 견적', 거래처: 'Fixture buyer', 담당: 'Operator', 유효기한: '2027-01-01',
  상태: '승인', 항목: [{ 품목: 'Part', 수량: 5, 단가: 12000 }], 소비세: 6000, 메모: 'Private' }
const file = 'p24.xlsx'
const originalHash = 'a'.repeat(64)
const converter = { converter: manifest.id, version: manifest.version, file }
function evidence(values: typeof fields, person?: string): EvidenceBook {
  return Object.fromEntries(Object.entries(tradeValues(type, values)).map(([field, value]) => [field, [{
    id: (person ?? 'file') + ':' + field, value, source: { kind: person ? 'person' : 'file',
      original: person ?? file, version: person ? '1' : originalHash, position: person ? field : 'Sheet!A1',
      observedAt: at, recordedAt: at, actor: { kind: person ? 'person' : 'plugin', id: person ?? 'fixture' },
      observation: { id: person ?? originalHash, controller: person ?? 'fixture', path: person ?? file },
    },
  }]]))
}
function approval(values: typeof fields) {
  const a = evidence(values, 'person-a')
  const b = evidence(values, 'person-b')
  return { candidate: { evidence: Object.fromEntries(Object.entries(a).map(([key, claims]) =>
    [key, [...claims, ...b[key]]])) }, selected: Object.keys(a), individual: [] }
}

function database(path: string, readOnly = false) {
  const sqlite = new DatabaseSync(path, { readOnly })
  let breakAfter: number | undefined
  const cell = openCell({ LOCAL_CELLS_DB: {
    prepare(sql) { return { bind: (...params: string[]) => ({ sql, params }) } as never },
    async batch(raw) {
      sqlite.exec('BEGIN')
      try {
        const results = (raw as unknown as { sql: string; params: string[] }[]).map(({ sql, params }) => {
          if (breakAfter !== undefined && sql.startsWith('INSERT INTO ' + cell.table('documents'))) {
            if (breakAfter-- === 0) { breakAfter = undefined; throw new Error('synthetic interrupted restore') }
          }
          const statement = sqlite.prepare(sql)
          if (/^\s*SELECT\b|\bRETURNING\b/i.test(sql)) return { success: true, results: statement.all(...params) }
          return { success: true, meta: { changes: Number(statement.run(...params).changes) } }
        })
        sqlite.exec('COMMIT')
        return results
      } catch (error) { sqlite.exec('ROLLBACK'); throw error }
    },
  } }, 'local_' + '4'.repeat(48))
  return { cell, close: () => sqlite.close(), interruptAfter: (n: number) => { breakAfter = n } }
}
type Cell = ReturnType<typeof database>['cell']

async function mcp(cell: Cell, scope: PluginScope, bytes: string) {
  const server = new Server({ name: 'p24-fixture', version: '1' }, { capabilities: { tools: {} } })
  addTools(server, cell, { tokenId: scope.tokenId, name: manifest.name }, scope)
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  await server.connect(transport)
  try {
    return await (await transport.handleRequest(new Request('http://localhost/mcp', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: bytes,
    }))).json()
  } finally { await server.close() }
}
function raw(name: string, args: unknown) {
  return JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
}
function v1(links?: string) {
  const id = links ? retry : normal
  return raw('estimate_propose', { input: 'plugin', fields, candidate: { evidence: evidence(fields),
    conversion: { ...converter, attempt: id, hash: originalHash, firstFailure: links,
      locations: Object.fromEntries(Object.keys(tradeValues(type, fields)).map(key => [key, { sheet: 'Sheet', cells: 'A1' }])) },
  } })
}

async function seed() {
  const db = database(join(folder, 'legacy.sqlite'))
  try {
    await initializeCell(db.cell)
    const { id } = await registerPlugin(db.cell, actor, manifest, releaseHash)
    await activatePlugin(db.cell, actor, id, [...reviewChecks])
    const token = await issuePluginCredential(db.cell, actor, id)
    const scope = (await readPluginScope(db.cell, id, token))!
    const failed = raw('record_import_failure', { ...converter, id: failure, hash: 'b'.repeat(64),
      stage: 'extract', reason: 'Sheet!C6 blank' })
    const requests = [v1(), failed, v1(failure)]
    for (const [index, input] of requests.entries()) {
      assert.ok((await mcp(db.cell, scope, input)).result?.structuredContent)
      await writeFile(join(folder, 'mcp-' + index + '.json'), input)
    }
    for (const draft of await listDrafts(db.cell)) {
      const confirmed = await confirmDraft(db.cell, draft.id, actor, draft.version,
        Object.keys(draft.candidate.evidence), [], evidence(fields, 'ledger'))
      assert.equal(confirmed.outcome, 'confirmed')
    }
    const local = await saveDocument('estimate', fields, undefined, approval(fields))
    const firstFields = { ...fields, 항목: [{ 품목: 'Part', 수량: 4, 단가: 12000 }], 소비세: 4800 }
    const first = await saveRevision(local, firstFields, 'correction', undefined, undefined, approval(firstFields))
    const current = await saveRevision(first, { ...fields, 건명: 'P24 최신' }, 'correction', undefined, undefined, approval(fields))
    const records = await listDocuments()
    const legacyFields = { ...fields, 건명: 'P24 미상 출처' }
    delete (legacyFields as Partial<typeof fields>).소비세
    const legacy: DocumentRecord = { id: 'p24-legacy-unknown', type, typeVersion: 1, fields: legacyFields, createdAt: at, updatedAt: at }
    assert.ok(findBuiltinType(type, 1))
    const archive = createCellArchive([...records, legacy])
    const wire = JSON.stringify(archive)
    assert.equal((await restoreDocuments(db.cell, wire)).verified, true)
    await writeFile(join(folder, 'archive.json'), wire)
    const senderStore = guestExchangeStore()
    const recipientStore = guestExchangeStore('p24-recipient')
    const mine = await deviceTransferKey()
    const peer = await deviceTransferKey('p24-recipient')
    const keys = new Map([mine, peer].map(entry => [entry.publicKey.address, entry.publicKey]))
    const clock = Date.parse(at)
    const authority: ExchangeAuthority = {
      async authorize() {},
      async key(address) { return keys.get(address)! },
      async invite(id) { return (await recipientStore.read()).state.invites.find(invite => invite.id === id)! },
      async disclosure(record) { return { fields: Object.keys(record.fields).filter(field => field !== '메모'),
        evidence: Object.keys(record.review!.fields) } },
    }
    const sender = documentExchange(senderStore, authority, mine, actor, () => clock)
    const recipient = documentExchange(recipientStore, authority, peer, 'p24-recipient', () => clock)
    await sender.verifyContact(peer.publicKey, peer.publicKey.fingerprint)
    await recipient.verifyContact(mine.publicKey, mine.publicKey.fingerprint)
    const invite = await recipient.issueInvite(mine.publicKey, type, clock + 10_000)
    const disclosed = Object.keys(first.fields).filter(field => field !== '메모')
    const preview = await sender.preview(local.id, first.revisionId, invite, disclosed)
    const envelope = await sender.seal(local.id, first.revisionId, invite, disclosed, preview.confirmation)
    assert.equal(await sender.seal(local.id, first.revisionId, invite, disclosed, preview.confirmation), envelope)
    assert.equal(preview.localRevision, first.revisionId)
    assert.deepEqual(preview.document.loss, { excluded: 1, unassessed: ['외부 관측의 독립성은 수신 측에서 검증'] })
    await writeFile(join(folder, 'transfer.json'), envelope)
    await writeFile(join(folder, 'transfer-outbox.json'), canonicalFields((await senderStore.read()).state.outgoing))
    await writeFile(join(folder, 'fixture.json'), JSON.stringify({
      at, id, token, earlier: first.revisionId, latest: current.revisionId, root: local.id,
    }))
  } finally { db.close() }
}

async function read(name: string) {
  const db = database(join(folder, name), true)
  try {
    const meta = JSON.parse(await readFile(join(folder, 'fixture.json'), 'utf8'))
    const scope = (await readPluginScope(db.cell, meta.id, meta.token))!
    assert.ok(scope)
    const tools = (await mcp(db.cell, scope, '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')).result.tools
    assert.deepEqual(tools.map((tool: { name: string }) => tool.name).sort(), ['estimate_propose', 'record_import_failure'])
    const history = await listPluginAttempts(db.cell, meta.id)
    assert.equal(history.attempts.find(item => item.id === retry)?.firstFailure, failure)
    assert.equal(history.attempts.find(item => item.id === failure)?.reason, 'Sheet!C6 blank')
    assert.equal((await findDocument(db.cell, normal))?.review?.draftApproval?.actor, actor)
    assert.equal((await findDocument(db.cell, retry))?.review?.draftApproval?.actor, actor)
    const prior = await findDocument(db.cell, meta.earlier)
    const latest = await findDocument(db.cell, meta.latest)
    assert.equal(prior?.review?.fields.합계.value, '52800')
    assert.equal(latest?.review?.fields.합계.value, '66000')
    assert.equal(prior?.fields.이전, 'doc:' + meta.root)
    const unknown = await findDocument(db.cell, 'p24-legacy-unknown')
    assert.equal(unknown?.typeVersion, 1)
    assert.equal(unknown?.review, undefined)
    assert.equal((await readTypedDocuments(db.cell, type, unknown!.id)).document, null)
    assert.equal(isLossless({ attemptId: unknown!.id, coverage: { checked: [], unassessed: ['unknown'] }, entries: [] }), false)
    const archive = await readFile(join(folder, 'archive.json'), 'utf8')
    assert.equal((await importCellArchive(archive)).verified, true)
    assert.equal((await getDocument(meta.root))?.revisionId, meta.latest)
    const confirmed = (await listDocuments()).find(row => row.id === meta.earlier)!
    const { 값 } = confirmed.fields
    const amounts = await prepareQuoteExport({ ...confirmed, id: meta.root, revisionId: confirmed.id,
      type, fields: 값 as typeof fields, typeVersion: 2 })
    assert.deepEqual([amounts.subtotal, amounts.tax, amounts.total], ['48000', '4800', '52800'])
    const tableHashes = Object.fromEntries(await Promise.all(
      (['plugin_registrations', 'import_attempts', 'documents', 'relations', 'document_exchange'] as const).map(async table => [
        table, sha(canonicalFields((await db.cell.rows(`SELECT * FROM ${db.cell.table(table)}`)).map(canonicalFields).sort())),
      ])))
    const envelope = await readFile(join(folder, 'transfer.json'), 'utf8')
    const outbox = await readFile(join(folder, 'transfer-outbox.json'), 'utf8')
    const [sent] = JSON.parse(outbox)
    assert.deepEqual(sent.document.loss, { excluded: 1, unassessed: ['외부 관측의 독립성은 수신 측에서 검증'] })
    assert.equal(sent.document.fields.건명, fields.건명)
    assert.equal(Object.hasOwn(sent.document, 'lossReport'), false)
    const transfer = { envelopeHash: sha(envelope), outboxHash: sha(outbox), pinnedRevision: meta.earlier, ...sent.document.loss }
    return { transfer, tools: tools.map((tool: {name: string}) => tool.name).sort(), releaseHash, history,
      requestHashes: await Promise.all([0, 1, 2].map(async index => sha(await readFile(join(folder, 'mcp-' + index + '.json'))))),
      archiveHash: sha(archive), tableHashes, migrations: await db.cell.rows(`SELECT version, hash FROM ${db.cell.table('schema_migrations')} ORDER BY version`),
      guestProjectionHash: sha(canonicalFields((await listDocuments()).map(canonicalFields).sort())),
      v2: (await listDrafts(db.cell)).filter(draft => draft.id.startsWith('codec-')).map(draft => ({
        id: draft.id, candidate: sha(canonicalFields(draft.fields)), reportVisible: Object.hasOwn(draft, 'codec'),
      })),
    }
  } finally { db.close() }
}

async function newOnly() {
  const db = database(join(folder, 'with-v2.sqlite'))
  try {
    const meta = JSON.parse(await readFile(join(folder, 'fixture.json'), 'utf8'))
    const scope = (await readPluginScope(db.cell, meta.id, meta.token))!
    const { submitCodecDraft } = await import('../server/cell-drafts')
    const { validateCodecSubmission } = await import('../src/core/codec-submission')
    const line = (await readFile(new URL('./fixtures/p22-codec-v2.jsonl', import.meta.url), 'utf8')).split('\n')[0]
    const args = JSON.parse(line).params.arguments
    args.result.proposal.fields = fields
    const checked = validateCodecSubmission(args, [args.selection])
    assert.ok(checked.valid)
    await submitCodecDraft(db.cell, checked, scope)
  } finally { db.close() }
}

async function bulk() {
  const db = database(join(folder, 'bulk.sqlite'))
  try {
    await initializeCell(db.cell)
    const count = 512
    const docs: DocumentRecord[] = Array.from({ length: count }, (_, index) => ({
      id: 'p24-bulk-' + index, type: '작업지시', typeVersion: 1, createdAt: at, updatedAt: at,
      fields: { 제목: 'Bulk fixture ' + index, 담당: 'Operator', 기한: '2027-01-01', 할일: ['Inspect'], 상태: '대기' },
    }))
    const wire = JSON.stringify(createCellArchive(docs))
    const { id } = await registerPlugin(db.cell, actor, manifest, releaseHash)
    await activatePlugin(db.cell, actor, id, [...reviewChecks])
    const scope = (await readPluginScope(db.cell, id, await issuePluginCredential(db.cell, actor, id)))!
    const planned = { inputCount: count, bytes: Buffer.byteLength(wire), concurrency: 4, runtime: process.version,
      inputHash: sha(wire), interruptionAfterWrites: 37 }
    console.log(JSON.stringify({ planned }))
    const start = performance.now()
    db.interruptAfter(37)
    await assert.rejects(restoreDocuments(db.cell, wire), /synthetic interrupted restore/)
    const [partial] = await db.cell.rows(`SELECT count(*) AS count FROM ${db.cell.table('documents')}`)
    assert.equal(partial.count, 37)
    const [resumed, concurrent, attempts] = await Promise.all([
      restoreDocuments(db.cell, wire), restoreDocuments(db.cell, wire),
      Promise.all([mcp(db.cell, scope, v1()), mcp(db.cell, scope, v1())]),
    ])
    const [sameA, sameB] = attempts
    assert.deepEqual(sameA, sameB)
    assert.equal(sameA.result.structuredContent.draftId, normal)
    const changed = JSON.parse(v1())
    changed.params.arguments.fields.건명 = 'conflict'
    assert.equal((await mcp(db.cell, scope, JSON.stringify(changed))).error.code, -32602)
    for (const result of [resumed, concurrent]) assert.equal(result.verified, true)
    assert.equal(resumed.results.length + concurrent.results.length, count * 2)
    assert.equal([...resumed.results, ...concurrent.results].filter(row => row.status === 'inserted').length, count - 37)
    const [draft] = await listDrafts(db.cell)
    const approved = await confirmDraft(db.cell, draft.id, actor, draft.version, Object.keys(draft.candidate.evidence), [], evidence(fields, 'ledger'))
    assert.equal(approved.outcome, 'confirmed')
    assert.equal((await confirmDraft(db.cell, draft.id, actor, draft.version, Object.keys(draft.candidate.evidence), [], evidence(fields, 'ledger'))).outcome, 'confirmed')
    const [summary] = await db.cell.rows(`SELECT
      (SELECT count(*) FROM ${db.cell.table('documents')} WHERE type='작업지시') AS restored,
      (SELECT count(*) FROM ${db.cell.table('import_attempts')}) AS attempts,
      (SELECT count(*) FROM ${db.cell.table('documents')} WHERE type='견적서') AS promotions`)
    assert.deepEqual({ ...summary }, { restored: count, attempts: 1, promotions: 1 })
    console.log(JSON.stringify({ checkpoint: partial.count, elapsedMs: Math.round(performance.now() - start), summary,
      replaySkips: [...resumed.results, ...concurrent.results].filter(row => row.status === 'skipped').length,
      conflictingReplayRejected: 1 }))
  } finally { db.close() }
}

async function pdf() {
  for (const [name, amounts] of [['earlier', ['48000', '4800', '52800']], ['latest', ['60000', '6000', '66000']]] as const) {
    const bytes = await readFile('/tmp/kata-p24-' + name + '.pdf')
    const decoded = (await readPdfText(Uint8Array.from(bytes))).replace(/\s/gu, '')
    const actual = decoded.match(/小計JPY(\d+)消費税JPY(\d+)合計JPY(\d+)/)?.slice(1)
    assert.deepEqual(actual, amounts)
    console.log(JSON.stringify({ name, hash: sha(bytes), bytes: bytes.length, amounts: actual }))
  }
}

switch (mode) {
  case 'seed': await seed(); break
  case 'read': console.log(JSON.stringify(await read(process.argv[4] ?? 'legacy.sqlite'))); break
  case 'new-only': await newOnly(); break
  case 'bulk': await bulk(); break
  case 'pdf': await pdf(); break
  default: throw new Error('Use seed, read, new-only, bulk, or pdf')
}
