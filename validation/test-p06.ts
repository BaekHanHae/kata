import assert from 'node:assert/strict'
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
