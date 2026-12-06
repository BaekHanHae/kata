import { profileStep } from './cpu-profile-probe'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import 'fake-indexeddb/auto'
import { d1ExchangeStore } from '../server/cell-exchange'
import { openCell, type CellEnv } from '../server/cell-storage'
import { transferKeyRegistry } from '../server/transfer-key-registry'
import type { AuthTiming } from '../server/request-timing'
import { documentExchange, type ExchangeAuthority, type ExchangeStore } from '../src/core/document-exchange'
import { confirmRevisions, deviceTransferKey, guestExchangeStore, listVisibleDocuments, pendingRevisions, saveDocument, saveRevision } from '../src/core/store'
import { protectTransfer, readTransfer } from '../src/core/transfer-envelope'
import { stable, tradeValues, type EvidenceBook } from '../src/core/trade-review'
import type { Candidates } from '../src/core/validator'

function database() {
  const sqlite = new DatabaseSync(':memory:')
  let failure: RegExp | undefined
  function prepare(sql: string) {
    return {
      bind(...params: string[]) {
        return {
          execute() {
            if (failure?.test(sql)) { failure = undefined; throw new Error('interrupted') }
            const statement = sqlite.prepare(sql)
            if (/^SELECT/i.test(sql)) return { success: true, results: statement.all(...params) }
            return { success: true, meta: { changes: Number(statement.run(...params).changes) } }
          },
          async first() { return sqlite.prepare(sql).get(...params) ?? null },
          async run() { return this.execute() },
          async all() { return this.execute() },
          async raw() {
            const query = sqlite.prepare(sql)
            query.setReturnArrays(true)
            return query.all(...params)
          },
        }
      },
    }
  }
  const db = { prepare, async batch(statements: ReturnType<ReturnType<typeof prepare>['bind']>[]) {
    sqlite.exec('BEGIN')
    try {
      const rows = statements.map(statement => statement.execute())
      sqlite.exec('COMMIT')
      return rows
    } catch (error) { sqlite.exec('ROLLBACK'); throw error }
  } }
  return { sqlite, db, fail: (query: RegExp) => { failure = query } }
}

const quote = { 건명: '시스템 개발', 거래처: '株式会社サンプル', 담당: '담당자',
  유효기한: '2026-12-31', 상태: '승인', 항목: [{ 품목: '설정', 수량: 5, 단가: 12000 }], 소비세: 6000, 메모: 'PRIVATE-MEMO' }
const at = '2026-12-04T00:00:00.000Z'
function evidence(type: string, fields: Candidates, observer: string, copied = false): EvidenceBook {
  return Object.fromEntries(Object.entries(tradeValues(type, fields)).map(([field, value]) => [
    field, (field === '소계' || field === '합계' ? ['a', 'b'] : ['a']).map(label => {
      const name = observer + (copied ? 'a' : label)
      return { id: label + field, value, source: {
        kind: 'person', original: name, version: '1', position: field, observedAt: at, recordedAt: at,
        actor: { kind: 'person', id: name }, observation: { id: name, controller: name, path: name },
      } }
    }),
  ]))
}

async function setup(d1?: NonNullable<CellEnv['ACCOUNTS_DB']>, d1Accounts?: NonNullable<CellEnv['ACCOUNTS_DB']>) {
  const a = 'isolated-' + crypto.randomUUID()
  const [aKey, bKey, cKey] = await Promise.all([deviceTransferKey(a), deviceTransferKey(a + '-B'), deviceTransferKey(a + '-C')])
  const Astore = guestExchangeStore(a)
  const local = database()
  const accounts = database()
  accounts.sqlite.exec(readFileSync(new URL('../migrations/accounts/0003_transfer_keys.sql', import.meta.url), 'utf8'))
  if (d1Accounts) await d1Accounts.exec(readFileSync(new URL('../migrations/accounts/0003_transfer_keys.sql', import.meta.url), 'utf8')
    .replace(/\n--> statement-breakpoint\n/g, '\n').split('\n').map(line => line.trim()).filter(Boolean).join(' ')
    .split(';').filter(line => line.trim()).join(';\n') + ';')
  const registry = transferKeyRegistry(d1Accounts ?? accounts.db as unknown as NonNullable<CellEnv['ACCOUNTS_DB']>)
  for (const item of [aKey, bKey, cKey]) await registry.publish(item.publicKey)
  const cell = openCell({ LOCAL_CELLS_DB: (d1 ?? local.db) as unknown as CellEnv['LOCAL_CELLS_DB'] }, 'local_' + '6'.repeat(48))
  const Bstore = await d1ExchangeStore(cell)
  const Cstore = guestExchangeStore(a + '-C')
  const stores = new Map<string, ExchangeStore>([[aKey.publicKey.address, Astore], [bKey.publicKey.address, Bstore]])
  let online = true
  let clock = Date.parse(at)
  const authority: ExchangeAuthority = {
    async authorize() { if (!online) throw new Error('authority-unavailable') },
    async key(address, version) { if (!online) throw new Error('authority-unavailable'); return registry.key(address, version) },
    async invite(id) {
      if (!online) throw new Error('authority-unavailable')
      for (const store of stores.values()) {
        const invite = (await store.read()).state.invites.find(item => item.id === id)
        if (invite) return invite
      }
      throw new Error('unknown-invite')
    },
    async disclosure(document) { return { fields: Object.keys(document.fields).filter(key => key !== '메모'),
      evidence: Object.keys(document.review?.fields ?? {}).filter(key => key !== '근거견적') } },
  }
  const now = () => clock
  const A = documentExchange(Astore, authority, aKey, 'fixture-a', now)
  const B = documentExchange(Bstore, authority, bKey, 'fixture-b', now)
  const C = documentExchange(Cstore, authority, cKey, 'fixture-c', now)
  await A.verifyContact(bKey.publicKey, bKey.publicKey.fingerprint)
  await B.verifyContact(aKey.publicKey, aKey.publicKey.fingerprint)
  const book = evidence('견적서', quote, 'source')
  const record = await saveDocument('estimate', quote, a, { candidate: { evidence: book },
    selected: Object.keys(book), individual: [] })
  const revised = await saveRevision(record, { ...record.fields, 건명: '개정 견적' }, undefined, a)
  await confirmRevisions(await pendingRevisions(a), a)
  const invite = await B.issueInvite(aKey.publicKey, '견적서', now() + 10_000)
  const selected = Object.keys(quote).filter(key => key !== '메모')
  const preview = await A.preview(record.id, revised.revisionId, invite, selected)
  const file = await A.seal(record.id, revised.revisionId, invite, selected, preview.confirmation)
  return { A, B, C, a, aKey, bKey, registry, Astore, Bstore, cell, local, record, revised, book, file, invite, preview,
    authority, now, advance: (ms: number) => { clock += ms }, offline: () => { online = false } }
}

test('local guest and D1 round trip, isolated draft, receipt ordering, transactional intake and confirmation', async t => {
  const miniflare = process.env.KATA_TRANSFER_MINIFLARE
  const module = miniflare ? await import(miniflare) : undefined
  const runtime = module ? new module.Miniflare(module.convertV4MiniflareOptions({
    name: 'exchange-fixture', modules: true, script: 'export default { fetch() { return new Response(null) } }',
    compatibilityDate: '2024-01-01', d1Databases: ['CELLS', 'ACCOUNTS'],
  })) : undefined
  if (runtime) t.after(() => runtime.dispose())
  const f = await setup(await runtime?.getD1Database('CELLS', 'exchange-fixture'), await runtime?.getD1Database('ACCOUNTS', 'exchange-fixture'))
  const folder = await mkdtemp(join(tmpdir(), 'kata-exchange-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const outbound = join(folder, 'quote.kata-transfer')
  await writeFile(outbound, f.file, { mode: 0o600 })
  const shipped = await readFile(outbound, 'utf8')
  if (!runtime) {
    f.local.fail(/UPDATE .*document_exchange/)
    await assert.rejects(f.B.receive(shipped), /interrupted/)
  }
  assert.equal((await f.Bstore.read()).state.incoming.length, 0)
  const same = await Promise.all([f.B.receive(shipped), f.B.receive(shipped)])
  assert.deepEqual(same[0], same[1])
  assert.equal((await f.Bstore.read()).state.incoming.length, 1)
  const [before] = await f.cell.rows(`SELECT count(*) AS count FROM ${f.cell.table('documents')}`)
  assert.equal(before.count, 0)
  const id = same[0].id
  const firstReceipt = await f.B.receipt(id)
  const pending = await f.B.inspect(id)
  assert.equal(pending.fields.메모, undefined)
  const copy = evidence('견적서', pending.fields, 'copy', true)
  const copiedPreview = await f.B.inspect(id, copy)
  await assert.rejects(f.B.decide(id, copiedPreview.confirmation, copy), /unconfirmed-fields/)
  const checked = evidence('견적서', pending.fields, 'receiving')
  const approved = (await f.B.inspect(id, checked)).confirmation
  await assert.rejects(f.B.decide(id, approved, copy), /stale-confirmation/)
  if (!runtime) {
    f.local.fail(/INSERT INTO .*_documents/)
    await assert.rejects(f.B.decide(id, approved, checked), /interrupted/)
  }
  assert.equal((await f.B.inspect(id)).status, 'received')
  assert.equal(await f.B.decide(id, approved, checked), 'confirmed')
  assert.equal(await f.B.decide(id, approved, checked), 'confirmed')
  await f.A.receive(await f.B.receipt(id))
  await f.A.receive(firstReceipt)
  assert.equal((await f.Astore.read()).state.outgoing[0].receipt, 'confirmed')
  const received = (await f.Bstore.read()).state.incoming[0]
  const fields = { ...pending.fields, 청구일: '2026-12-04', 입금기한: '2026-12-31', 상태: '발행됨',
    근거견적: 'doc:' + received.localId, 거래근거: 'doc:' + received.localId }
  delete fields.유효기한
  const { decode, insertDocument } = await import('../server/cell-documents')
  const { buildReview, reviewVersion } = await import('../src/core/trade-review')
  const book = evidence('청구서', fields, 'invoice')
  const invoice = decode({ id: crypto.randomUUID(), type: '청구서', typeVersion: 2,
    fields, review: buildReview('청구서', fields, { evidence: book }, Object.keys(book), [], 'fixture-b', at,
      await reviewVersion(fields)), created_at: at, updated_at: at })
  if (typeof invoice === 'string') assert.fail(invoice)
  assert.equal((await insertDocument(f.cell, invoice)).status, 'inserted')
  const reverse = await f.A.issueInvite(f.bKey.publicKey, '청구서', f.now() + 10_000)
  const selected = Object.keys(fields)
  const preview = await f.B.preview(invoice.id, 'base', reverse, selected)
  const file = await f.B.seal(invoice.id, 'base', reverse, selected, preview.confirmation)
  const inbound = join(folder, 'invoice.kata-transfer')
  await writeFile(inbound, file, { mode: 0o600 })
  const reply = await f.A.receive(await readFile(inbound, 'utf8'))
  const opened = await readTransfer(file, f.aKey, f.authority.key)
  if (opened.payload.kind !== 'document') assert.fail('expected invoice')
  const extraInvite = await f.A.issueInvite(f.bKey.publicKey, '청구서', f.now() + 10_000)
  const foreign = structuredClone(opened.payload.document) as typeof preview.document
  foreign.origin.document = '1'.repeat(64)
  foreign.refs.거래근거.document = '2'.repeat(64)
  const mismatch = await protectTransfer({ ...opened.payload, id: crypto.randomUUID(), invite: extraInvite,
    document: foreign }, f.bKey, f.aKey.publicKey)
  await assert.rejects(f.A.receive(mismatch.file), /different-trade/)
  foreign.refs.근거견적 = foreign.refs.거래근거
  const unresolved = await protectTransfer({ ...opened.payload, id: crypto.randomUUID(), invite: extraInvite,
    document: foreign }, f.bKey, f.aKey.publicKey)
  const held = await f.A.receive(unresolved.file)
  const heldPreview = await f.A.inspect(held.id)
  const heldEvidence = evidence('청구서', { ...heldPreview.fields, 근거견적: 'doc:absent' }, 'alternate')
  const heldApproval = await f.A.inspect(held.id, heldEvidence)
  assert.equal(heldApproval.hold, 'unresolved-reference')
  await assert.rejects(f.A.decide(held.id, heldApproval.confirmation, heldEvidence), /unresolved-reference/)
  assert.equal((await listVisibleDocuments(f.a)).length, 1)
  const draft = await f.A.inspect(reply.id)
  assert.equal(draft.fields.근거견적, 'doc:' + f.record.id)
  const returnEvidence = evidence('청구서', draft.fields, 'return-check')
  const returnApproval = await f.A.inspect(reply.id, returnEvidence)
  assert.equal(await f.A.decide(reply.id, returnApproval.confirmation, returnEvidence), 'confirmed')
  const docs = await listVisibleDocuments(f.a)
  assert.equal(docs.length, 2)
  const saved = docs.find(item => item.type === '청구서')!
  assert.equal(saved.fields.상태, '발행됨')
  assert.equal(saved.fields.근거견적, 'doc:' + f.record.id)
  assert.equal(saved.fields.견적개정, 'doc:' + f.revised.revisionId)
  assert.equal(tradeValues(saved.type, saved.fields).합계, '66000')
  await saveRevision(f.revised, { ...f.revised.fields, 건명: '수정한 이름' }, undefined, f.a)
  await confirmRevisions(await pendingRevisions(f.a), f.a)
  assert.equal((await f.Bstore.readDocument(received.localId!))?.fields.건명, '개정 견적')
  assert.equal((await f.Bstore.read()).state.incoming[0].actor, 'fixture-b')
})

test('third cell, data tampering, authenticated conflict, rejection replay, expiry and revocation', async () => {
  const f = await setup()
  const input = await readTransfer(f.file, f.bKey, f.authority.key)
  if (input.payload.kind !== 'document') assert.fail('expected document')
  assert.equal(f.aKey.signing.extractable, false)
  assert.equal((await deviceTransferKey(f.a)).publicKey.address, f.aKey.publicKey.address)
  await assert.rejects(f.C.receive(f.file), /authentication-failed/)
  const box = JSON.parse(f.file)
  box.ciphertext = (box.ciphertext.startsWith('A') ? 'B' : 'A') + box.ciphertext.slice(1)
  await assert.rejects(f.B.receive(stable(box)), /authentication-failed/)
  const forgedKey = await deviceTransferKey(f.a + '-forgery')
  const forged = await protectTransfer(input.payload, { ...forgedKey, publicKey: f.aKey.publicKey }, f.bKey.publicKey)
  await assert.rejects(f.B.receive(forged.file), /authentication-failed/)
  const first = await f.B.receive(f.file)
  const variant = { ...input.payload, issuedAt: input.payload.issuedAt - 1 }
  const conflict = await protectTransfer(variant, f.aKey, f.bKey.publicKey)
  assert.equal((await f.B.receive(conflict.file)).status, 'conflict')
  const pending = await f.B.inspect(first.id)
  assert.equal(await f.B.decide(first.id, pending.confirmation), 'rejected')
  const reused = await protectTransfer({ ...input.payload, id: crypto.randomUUID() }, f.aKey, f.bKey.publicKey)
  await assert.rejects(f.B.receive(reused.file), /invite-unavailable/)
  const renewed = await f.B.issueInvite(f.aKey.publicKey, '견적서', input.payload.expiresAt)
  const replay = await protectTransfer({ ...input.payload, invite: renewed, id: crypto.randomUUID() }, f.aKey, f.bKey.publicKey)
  assert.equal((await f.B.receive(replay.file)).status, 'rejected')
  const expires = await f.B.issueInvite(f.aKey.publicKey, '견적서', input.payload.expiresAt)
  const expiring = await protectTransfer({ ...input.payload, invite: expires, id: crypto.randomUUID() }, f.aKey, f.bKey.publicKey)
  f.advance(10_001)
  await assert.rejects(f.B.receive(expiring.file), /invite-unavailable/)
  await f.registry.close(f.aKey.publicKey.address, 1)
  await assert.rejects(f.B.receive(f.file), /authentication-failed/)
  f.offline()
  await assert.rejects(f.B.receive(f.file), /authority-unavailable/)
  const state = (await f.Bstore.read()).state
  assert.equal(state.incoming.length, 1)
  assert.equal(state.audit.filter(item => item.action === 'conflict').length, 1)
  assert.ok(!JSON.stringify(state.audit).includes('PRIVATE-MEMO'))
})

test('previews are read-only and stale permissions and pending revocation stop writes', async () => {
  const f = await setup()
  const selected = Object.keys(quote).filter(key => key !== '메모')
  const freshInvite = await f.B.issueInvite(f.aKey.publicKey, '견적서', f.now() + 20_000)
  const baseline = (await f.Astore.read()).version
  await assert.rejects(f.A.preview(f.record.id, 'base', freshInvite, Object.keys(quote)), /field-not-approved/)
  const preview = await f.A.preview(f.record.id, 'base', freshInvite, selected)
  assert.equal((await f.Astore.read()).version, baseline)
  await f.B.revokeInvite(freshInvite)
  await assert.rejects(f.A.seal(f.record.id, 'base', freshInvite, selected, preview.confirmation), /invalid-invite/)
  const received = await f.B.receive(f.file)
  const pending = await f.B.inspect(received.id)
  const checked = evidence('견적서', pending.fields, 'local-source')
  const approval = await f.B.inspect(received.id, checked)
  await f.B.revokeInvite(f.invite)
  await assert.rejects(f.B.decide(received.id, approval.confirmation, checked), /invite-revoked/)
  const [count] = await f.cell.rows(`SELECT count(*) AS count FROM ${f.cell.table('documents')}`)
  assert.equal(count.count, 0)
})

test('product exchange serializes account revocation and restores a missing rejected ledger at the current checkpoint', async () => {
  const { runExchangeSession, restoreWhileExchangeLocked, withExchangeLock } = await import('../server/exchange-session')
  const { decode, insertDocument, restoreDocuments } = await import('../server/cell-documents')
  const { buildReview, reviewVersion } = await import('../src/core/trade-review')
  const { createCellArchive } = await import('../src/core/cell-archive')
  const accounts = database()
  for (const migration of ['0000_accounts', '0001_cells', '0003_transfer_keys', '0004_exchange_owners']) {
    accounts.sqlite.exec(readFileSync(new URL('../migrations/accounts/' + migration + '.sql', import.meta.url), 'utf8'))
  }
  const local = database()
  const env: CellEnv = { ACCOUNTS_DB: accounts.db as unknown as CellEnv['ACCOUNTS_DB'],
    LOCAL_CELLS_DB: local.db as unknown as CellEnv['LOCAL_CELLS_DB'] }
  const a = openCell(env, 'local_' + 'a'.repeat(48))
  const b = openCell(env, 'local_' + 'b'.repeat(48))
  for (const [user, cell] of [['fixture-a', a], ['fixture-b', b]] as const) {
    accounts.sqlite.prepare('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)')
      .run(user, user, user + '@invalid.example')
    accounts.sqlite.prepare('INSERT INTO cells (user_id, cell_db_id, created_at) VALUES (?, ?, 0)').run(user, cell.id)
  }
  const session = async () => {}
  const A = (action: string, input = {}) => runExchangeSession(env, 'fixture-a', a, { ...input, action }, session) as Promise<any>
  const B = (action: string, input = {}) => runExchangeSession(env, 'fixture-b', b, { ...input, action }, session) as Promise<any>
  const aKey = await A('register')
  const bKey = await B('register')
  assert.equal(aKey.recovery, undefined)
  assert.equal(bKey.version, 1)
  const qr = await import('qrcode')
  await A('contact', { peer: bKey.address, fingerprint: bKey.fingerprint })
  await B('contact', { peer: aKey.address, fingerprint: aKey.fingerprint })
  const book = evidence('견적서', quote, 'product-source')
  const document = decode({ id: crypto.randomUUID(), type: '견적서', typeVersion: 2, fields: quote,
    created_at: at, updated_at: at, review: buildReview('견적서', quote, { evidence: book }, Object.keys(book),
      [], 'fixture-a', at, await reviewVersion(quote)) })
  if (typeof document === 'string') assert.fail(document)
  assert.equal((await insertDocument(a, document)).status, 'inserted')
  const code = (await B('invite', { peer: aKey.address, type: '견적서' })).code
  const { applyCellLibraryPack, previewCellLibraryPack } = await import('../server/cell-library')
  const { findDocument } = await import('../server/cell-documents')
  const { exportQuotePdf, QuoteExportIssue } = await import('../src/export/quote-export')
  const { exchangeApi } = await import('../server/exchange-api')
  const { cellApi } = await import('../server/cell-api')
  const { createAuth } = await import('../server/auth')
  const kanban = readFileSync(new URL('../templates/library/dev-project-kanban.pack.json', import.meta.url), 'utf8')
  const library = await previewCellLibraryPack(a, kanban)
  assert.equal((await applyCellLibraryPack(a, kanban, library.confirmation, 'fixture-a')).state, 'applied')
  const definitions = await Promise.all(library.mapping.map(({ documentId }) => findDocument(a, documentId)))
  const project = definitions.find(entry => (entry?.fields.정의 as { name?: string } | undefined)?.name === '프로젝트')
  assert.ok(project)
  assert.equal((project.fields.정의 as { revision: number }).revision, 1)
  const projectRecord = decode({ id: crypto.randomUUID(), type: '사용자 정의 문서', typeVersion: 1, fields: {
    타입정의: 'doc:' + project.id, 정의: project.fields.정의, 값: { 이름: 'P07 프로젝트', 상태: '진행중' },
  }, created_at: at, updated_at: at })
  if (typeof projectRecord === 'string') assert.fail(projectRecord)
  assert.equal((await insertDocument(a, projectRecord)).status, 'inserted')
  const savedProject = await (await d1ExchangeStore(a)).readDocument(projectRecord.id, 'base')
  assert.ok(savedProject)
  let compilerLoads = 0
  await assert.rejects(exportQuotePdf(savedProject, async () => {
    compilerLoads += 1
    throw new Error('unexpected compiler load')
  }), (error: unknown) => error instanceof QuoteExportIssue && error.stage === 'input'
    && error.path === '/typeVersion' && error.code === 'unsupported-type')
  assert.equal(compilerLoads, 0)

  const origin = 'https://phase1-fixture.invalid'
  const secret = crypto.randomUUID() + crypto.randomUUID()
  const sessionToken = crypto.randomUUID()
  const signature = createHmac('sha256', secret).update(sessionToken).digest('base64')
  const timestamp = Date.now()
  accounts.sqlite.prepare('INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), timestamp + 60_000, sessionToken, timestamp, timestamp, 'fixture-a')
  const sessionEnv = { ...env, BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: secret }
  const sessionHeaders = { Cookie: '__Secure-better-auth.session_token=' + encodeURIComponent(sessionToken + '.' + signature) }
  const auth = createAuth(sessionEnv)!
  const authenticated = await profileStep('auth session', () => auth.api.getSession({ headers: new Headers(sessionHeaders), query: { disableRefresh: true } }))
  assert.equal(authenticated?.user.id, 'fixture-a')
  const pulled = await profileStep('GET /api/documents', () => cellApi('documents')({
    env: sessionEnv, request: new Request(origin + '/api/documents', { headers: sessionHeaders }),
  }))
  assert.equal(pulled.status, 200)
  assert.ok((await pulled.json() as { documents: { id: string }[] }).documents.some(row => row.id === document.id))
  const response = await exchangeApi({ env: sessionEnv,
    request: new Request(origin + '/api/cell/exchange', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Kata-User': 'fixture-a',
        Cookie: '__Secure-better-auth.session_token=' + encodeURIComponent(sessionToken + '.' + signature) },
      body: JSON.stringify({ action: 'preview', id: projectRecord.id, revision: 'base', peer: bKey.address, code, selected: ['이름'] }),
    }),
  })
  assert.deepEqual([response.status, await response.json()], [422, { message: 'not-confirmed' }])
  assert.equal((await (await d1ExchangeStore(a)).read()).state.outgoing.length, 0)
  assert.equal((await (await d1ExchangeStore(b)).read()).state.incoming.length, 0)
  const matrix = qr.create(code)
  assert.equal(matrix.segments.map((segment: { data: { toString(): string } }) => Buffer.from(segment.data as unknown as Uint8Array).toString('utf8')).join(''), code)
  assert.equal((await B('status')).invites[0].status, 'issued')
  const send = { id: document.id, revision: 'base', peer: bKey.address, code, selected: Object.keys(quote).filter(name => name !== '메모') }
  const preview = await A('preview', send)
  const { file } = await profileStep('exchange seal', () => A('seal', { ...send, confirmation: preview.confirmation }))
  const old = await (await d1ExchangeStore(b)).read()
  const { file: oldBackup } = await B('backup-journal')
  const received = await profileStep('exchange receive', () => B('receive', { file }))
  assert.equal((await B('status')).invites[0].status, 'consumed')
  const review = await B('inspect', { id: received.id })
  assert.equal((await B('decide', { id: received.id, confirmation: review.confirmation })).status, 'rejected')
  const second = { ...document, id: crypto.randomUUID() }
  assert.equal((await insertDocument(a, second)).status, 'inserted')
  const nextCode = (await B('invite', { peer: aKey.address, type: '견적서' })).code
  const nextSend = { ...send, id: second.id, code: nextCode }
  const nextPreview = await A('preview', nextSend)
  const { file: nextFile } = await A('seal', { ...nextSend, confirmation: nextPreview.confirmation })
  const nextReceived = await B('receive', { file: nextFile })
  const nextReview = await B('inspect', { id: nextReceived.id })
  const extra = evidence('견적서', nextReview.fields, 'receiver')
  const confirm = await B('inspect', { id: nextReceived.id, evidence: extra })
  await B('revoke', { id: nextCode })
  await assert.rejects(B('decide', { id: nextReceived.id, confirmation: confirm.confirmation, evidence: extra }), /invite-revoked/)
  const third = { ...document, id: crypto.randomUUID() }
  assert.equal((await insertDocument(a, third)).status, 'inserted')
  const thirdCode = (await B('invite', { peer: aKey.address, type: '견적서' })).code
  const thirdSend = { ...send, id: third.id, code: thirdCode }
  const thirdPreview = await A('preview', thirdSend)
  const { file: thirdFile } = await A('seal', { ...thirdSend, confirmation: thirdPreview.confirmation })
  const thirdReceived = await B('receive', { file: thirdFile })
  const thirdDraft = await B('inspect', { id: thirdReceived.id })
  const thirdEvidence = evidence('견적서', thirdDraft.fields, 'independent')
  const thirdApproval = await B('inspect', { id: thirdReceived.id, evidence: thirdEvidence })
  const [draftCount] = await b.rows(`SELECT count(*) AS count FROM ${b.table('documents')}`)
  assert.equal(draftCount.count, 0)
  assert.equal((await B('decide', { id: thirdReceived.id, evidence: thirdEvidence,
    confirmation: thirdApproval.confirmation })).status, 'confirmed')
  const confirmedStatus = (await B('status')).incoming.find((item: { id: string }) => item.id === thirdReceived.id)
  assert.equal(confirmedStatus.confirmer, 'fixture-b')
  assert.ok(confirmedStatus.localId)
  assert.ok(confirmedStatus.confirmationVersion)
  const keys = await A('rotate')
  assert.equal(keys.version, 2)
  await assert.rejects(B('decide', { id: nextReceived.id, confirmation: nextReview.confirmation }), /transfer-key-unavailable/)
  const readState = await B('status')
  assert.equal(readState.incoming[0].approval.version, document.review!.version)
  assert.equal(readState.incoming[0].status, 'rejected')
  assert.equal((await A('status')).outgoing[0].localId, document.id)
  const [before] = await b.rows(`SELECT count(*) AS count FROM ${b.table('documents')}`)
  assert.equal(before.count, 1)
  const archive = JSON.stringify(createCellArchive([]))
  await restoreWhileExchangeLocked(env.ACCOUNTS_DB!, 'fixture-b', () => restoreDocuments(b, archive))
  await assert.rejects(B('receive', { file }), /reconciliation-required/)
  await B('reconcile')
  const { file: latest } = await B('backup-journal')
  // Model a physical rollback of the transfer tables while keeping the account authority current.
  await b.batch([{ sql: `UPDATE ${b.table('document_exchange')} SET version = ?, state = ? WHERE id = 1`,
    params: [old.version, JSON.stringify(old.state)] }])
  await assert.rejects(B('receive', { file }), /checkpoint-mismatch/)
  await assert.rejects(B('recover-journal', { file: oldBackup }), /recovery-checkpoint-mismatch/)
  await B('recover-journal', { file: latest })
  assert.deepEqual((await B('status')).invites.map((item: { status: string }) => item.status), ['consumed', 'revoked', 'consumed'])
  assert.equal((await B('status')).incoming.length, 3)
  const mapping = (await B('status')).incoming.find((item: { id: string }) => item.id === thirdReceived.id)
  assert.equal(mapping.localId, confirmedStatus.localId)
  assert.equal(mapping.confirmationVersion, confirmedStatus.confirmationVersion)
  assert.equal((await B('status')).incoming[0].status, 'rejected')
  await assert.rejects(B('receive', { file }), /authentication-failed/)
  await assert.rejects(withExchangeLock(env.ACCOUNTS_DB!, () => A('close')), /exchange-busy/)
  const [after] = await b.rows(`SELECT count(*) AS count FROM ${b.table('documents')}`)
  assert.equal(after.count, 1)
})

test('optimized HTTP session reads verify signatures, expiry and immediate revocation without serving session cookies from cache', async () => {
  const { onRequest } = await import('../functions/api/auth/[[path]]')
  const { sqlite, db } = database()
  sqlite.exec(readFileSync(new URL('../migrations/accounts/0000_accounts.sql', import.meta.url), 'utf8'))
  const origin = 'https://auth-fixture.invalid'
  const secret = crypto.randomUUID() + crypto.randomUUID()
  const env = { ACCOUNTS_DB: db as unknown as CellEnv['ACCOUNTS_DB'], BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: secret }
  const now = Date.now()
  sqlite.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
    .run('fixture', 'Fixture', 'fixture@invalid.example', now, now)
  sqlite.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
    .run('second-fixture', 'Second Fixture', 'second-fixture@invalid.example', now, now)
  const insert = (token: string, expiry: number, user = 'fixture') => sqlite
    .prepare('INSERT INTO session (id,expires_at,token,created_at,updated_at,user_id) VALUES (?,?,?,?,?,?)')
    .run(token, expiry, token, now, now, user)
  const token = 'valid-session'
  insert(token, now + 60_000)
  insert('second-session', now + 60_000, 'second-fixture')
  insert('expired-session', now - 60_000)
  const cookie = (value: string, signingSecret = secret) => '__Secure-better-auth.session_token='
    + encodeURIComponent(value + '.' + createHmac('sha256', signingSecret).update(value).digest('base64'))
  const call = (path: string, value: string, method = 'GET', requestEnv = env, authTiming?: AuthTiming) => onRequest({ env: requestEnv, authTiming,
    request: new Request(origin + '/api/auth/' + path, { method,
      headers: { Cookie: value, Origin: origin, 'cf-connecting-ip': '192.0.2.1' } }) })
  try {
    const firstTiming: AuthTiming = {}
    const accepted = await call('get-session', cookie(token), 'GET', env, firstTiming)
    assert.equal(firstTiming.initialization, 'fresh')
    assert.equal(accepted.status, 200)
    assert.equal(accepted.headers.get('Cache-Control'), 'no-store')
    const cookies = accepted.headers.getSetCookie().join('\n')
    for (const attribute of ['Secure', 'HttpOnly', 'SameSite=Lax']) assert.ok(cookies.includes(attribute), attribute)
    assert.doesNotMatch(cookies, /session_data/)
    assert.ok(sqlite.prepare('SELECT expires_at FROM session WHERE token=?').get(token)!.expires_at as number > now + 60_000)
    assert.equal((await accepted.json() as { user: { id: string } }).user.id, 'fixture')
    const repeatTiming: AuthTiming = {}
    const repeated = await call('get-session?disableRefresh=true', cookie(token), 'GET', env, repeatTiming)
    assert.equal(repeatTiming.initialization, 'reused')
    assert.equal((await repeated.json() as { user: { id: string } }).user.id, 'fixture')
    const users = await Promise.all([cookie(token), cookie('second-session'), '', cookie('second-session')].map(async value =>
      (await (await call('get-session?disableRefresh=true', value)).json() as { user: { id: string } } | null)?.user.id))
    assert.deepEqual(users, ['fixture', 'second-fixture', undefined, 'second-fixture'])
    const otherEnv = { ...env, BETTER_AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID() }
    assert.equal(await (await call('get-session', cookie(token), 'GET', otherEnv)).json(), null)
    const otherSession = await call('get-session', cookie(token, otherEnv.BETTER_AUTH_SECRET), 'GET', otherEnv)
    assert.equal((await otherSession.json() as { user: { id: string } }).user.id, 'fixture')
    assert.equal(await (await call('get-session', cookie(token, 'invalid-signature'))).json(), null)
    assert.equal(await (await call('get-session', cookie('expired-session'))).json(), null)
    sqlite.prepare('DELETE FROM session WHERE token=?').run(token)
    assert.equal(await (await call('get-session', cookie(token))).json(), null)

    insert('logout-session', now + 60_000)
    const logoutCookie = cookie('logout-session')
    assert.equal((await call('sign-out', logoutCookie, 'POST')).status, 200)
    assert.equal(await (await call('get-session', logoutCookie)).json(), null)
  } finally { sqlite.close() }
})

test('optimized session rate limiter admits at most the shared database rule under concurrent load', async () => {
  const { sessionRateLimitStorage } = await import('../server/auth-session-rate-limit')
  const { sqlite, db } = database()
  sqlite.exec(readFileSync(new URL('../migrations/accounts/0000_accounts.sql', import.meta.url), 'utf8'))
  const limiter = sessionRateLimitStorage(db as unknown as NonNullable<CellEnv['ACCOUNTS_DB']>)
  try {
    const rule = { window: 10, max: 3 }
    const values = await Promise.all(Array.from({ length: 10 }, () => limiter.consume('fixture-key', rule)))
    assert.equal(values.filter(result => result.allowed).length, 3)
    assert.ok(values.filter(result => !result.allowed).every(result => result.retryAfter! > 0))
    const row = sqlite.prepare('SELECT count, last_request FROM rate_limit WHERE key=?').get('fixture-key')!
    assert.equal(row.count, 3)
    assert.equal((await limiter.consume('fixture-key', rule)).allowed, false)
    assert.equal(sqlite.prepare('SELECT last_request FROM rate_limit WHERE key=?').get('fixture-key')?.last_request, row.last_request)
    sqlite.prepare('UPDATE rate_limit SET last_request=? WHERE key=?').run(Date.now() - 10_001, 'fixture-key')
    assert.equal((await limiter.consume('fixture-key', rule)).allowed, true)
    assert.equal(sqlite.prepare('SELECT count FROM rate_limit WHERE key=?').get('fixture-key')?.count, 1)
    assert.equal((await limiter.consume('other-key', rule)).allowed, true)
  } finally { sqlite.close() }
})
