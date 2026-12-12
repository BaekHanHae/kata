import { observedAccountsDb } from './accounts-d1'
import { documentExchange, type ExchangeAuthority, type ExchangeState } from '../src/core/document-exchange'
import { generateStoredTransferKey, openStoredTransferKey, openExchangeRecovery, protectExchangeRecovery, type PublicTransferKey, type StoredTransferKey } from '../src/core/transfer-envelope'
import { findBuiltinType } from '../src/core/builtin-types'
import { reviewVersion, stable, tradeValues, type EvidenceBook } from '../src/core/trade-review'
import { d1ExchangeStore } from './cell-exchange'
import { openCell, type CellDatabase, type CellEnv } from './cell-storage'
import { transferKeyRegistry } from './transfer-key-registry'

type Accounts = NonNullable<CellEnv['ACCOUNTS_DB']>
type Owner = { address: string; checkpoint: string; pending: string | null; restoring: number }

export class ExchangeSessionIssue extends Error {}
const issue = (code: string): never => { throw new ExchangeSessionIssue(code) }
const knownId = /^[a-zA-Z0-9_-]{1,128}$/
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

export async function withExchangeLock<T>(accounts: Accounts, task: () => Promise<T>): Promise<T> {
  const holder = crypto.randomUUID()
  const lock = await accounts.prepare('INSERT INTO exchange_mutex (id, holder) VALUES (1, ?) ON CONFLICT DO NOTHING')
    .bind(holder).run()
  if (!lock.meta.changes) issue('exchange-busy')
  try { return await task() }
  finally { await accounts.prepare('DELETE FROM exchange_mutex WHERE id = 1 AND holder = ?').bind(holder).run() }
}

function ownerFor(accounts: Accounts, user: string) {
  return accounts.prepare('SELECT address, checkpoint, pending, restoring FROM exchange_owners WHERE user_id = ?')
    .bind(user).first<Owner>()
}

async function activeKey(accounts: Accounts, address: string) {
  const key = await accounts.prepare('SELECT version FROM transfer_keys WHERE address = ? AND closed_at IS NULL')
    .bind(address).first<{ version: number }>()
  return key ? transferKeyRegistry(accounts).key(address, key.version) : null
}

async function checkMappings(cell: CellDatabase, state: ExchangeState) {
  const store = await d1ExchangeStore(cell)
  for (const item of state.incoming) {
    if (item.status !== 'confirmed') continue
    const document = item.localId && await store.readDocument(item.localId, 'base')
    if (!document || document.type !== item.document.type || !document.review
      || document.review.approved.actor !== item.actor || document.review.version !== item.localVersion
      || await reviewVersion(document.fields) !== item.localVersion) issue('reconciliation-document-mismatch')
  }
}

async function reconcile(accounts: Accounts, user: string, cell: CellDatabase, owner: Owner, force: boolean) {
  const store = await d1ExchangeStore(cell)
  const { version, state } = await store.read()
  if (version !== owner.checkpoint && version !== owner.pending) {
    await accounts.prepare('UPDATE exchange_owners SET restoring = 1 WHERE user_id = ?').bind(user).run()
    issue('reconciliation-checkpoint-mismatch')
  }
  if (owner.restoring && !force) issue('reconciliation-required')
  if (force || owner.pending) {
    await checkMappings(cell, state)
    await accounts.prepare('UPDATE exchange_owners SET checkpoint = ?, pending = NULL, restoring = 0 WHERE user_id = ?')
      .bind(version, user).run()
  }
  return version
}

export async function restoreWhileExchangeLocked<T>(accounts: Accounts, user: string, task: () => Promise<T>) {
  return withExchangeLock(accounts, async () => {
    await accounts.prepare('UPDATE exchange_owners SET restoring = 1 WHERE user_id = ?').bind(user).run()
    return task()
  })
}

function sendInput(data: Record<string, unknown>) {
  const { id, revision, code, selected } = data
  if (typeof id !== 'string' || !knownId.test(id) || typeof revision !== 'string' || !knownId.test(revision)
    || typeof code !== 'string' || !uuid.test(code) || !Array.isArray(selected) || selected.length > 30
    || selected.some(item => typeof item !== 'string' || item.length > 80)) return issue('invalid-selection')
  return [id, revision, code, selected as string[]] as const
}

export async function runExchangeSession(env: CellEnv, user: string, cell: CellDatabase,
  data: Record<string, unknown>, checkSession: () => Promise<void>) {
  const accounts = observedAccountsDb(env.ACCOUNTS_DB ?? issue('registry-unavailable'))
  return withExchangeLock(accounts, async () => {
    await checkSession()
    const base = await d1ExchangeStore(cell)
    let owner = await ownerFor(accounts, user)
    if (!owner) {
      if (data.action === 'status') return { key: null, invites: [], incoming: [], outgoing: [], restoring: false }
      if (data.action !== 'register') return issue('register-key-first')
      const { version } = await base.read()
      await accounts.prepare('INSERT INTO exchange_owners (user_id, address, checkpoint) VALUES (?, ?, ?)')
        .bind(user, crypto.randomUUID(), version).run()
      owner = await ownerFor(accounts, user)
    }
    if (!owner) return issue('registry-unavailable')
    const address = owner.address
    const identity = cell.table('exchange_identity')
    const registry = transferKeyRegistry(accounts)
    const active = await activeKey(accounts, address)
    if (data.action === 'status') {
      const { version, state } = await base.read()
      return {
        address, key: active, keys: (await accounts.prepare(
          'SELECT version, fingerprint, closed_at AS closedAt FROM transfer_keys WHERE address = ? ORDER BY version DESC',
        ).bind(address).all()).results, restoring: Boolean(owner.restoring || owner.pending || version !== owner.checkpoint),
        invites: state.invites.map(item => ({ id: item.id, type: item.type, from: item.from.address,
          expiresAt: item.expiresAt, status: item.revoked ? 'revoked' : item.consumed ? 'consumed'
            : item.expiresAt <= Date.now() ? 'expired' : 'issued' })),
        incoming: state.incoming.map(item => ({
          id: item.id, status: item.status, source: item.document.origin, approval: item.document.sourceApproval,
          itemType: item.document.type, confirmer: item.status === 'confirmed' ? item.actor : undefined,
          confirmationVersion: item.status === 'confirmed' ? item.localVersion : undefined, localId: item.localId,
        })),
        outgoing: state.outgoing.map(item => ({ id: item.id, status: item.receipt ?? 'sealed', recipient: item.peer.address,
          source: item.document.origin, approval: item.document.sourceApproval, localId: item.localId,
          localRevision: item.localRevision, actor: item.actor, at: item.at })),
      }
    }
    if (data.action === 'reconcile') {
      await reconcile(accounts, user, cell, owner, true)
      return { reconciled: true }
    }
    if (data.action === 'close') {
      return { closed: active ? await registry.close(address, active.version) : false }
    }
    if (data.action === 'recover-journal') {
      if (!owner.restoring || owner.pending || typeof data.file !== 'string') return issue('reconciliation-required')
      // Bind the recovered ledger to the active key and the authority's latest checkpoint.
      if (!active) return issue('active-key-required')
      const [row] = await cell.rows(`SELECT key_data FROM ${identity} WHERE version = ?`, [String(active.version)])
      if (!row) return issue('reconciliation-key-mismatch')
      const key = JSON.parse(String(row.key_data)) as StoredTransferKey
      if (stable(key.publicKey) !== stable(active)) return issue('reconciliation-key-mismatch')
      const recovered = await openExchangeRecovery(key, owner.checkpoint, data.file) as ExchangeState
      await checkMappings(cell, recovered)
      const original = await base.read()
      const [updated] = await cell.batch([{ sql: `UPDATE ${cell.table('document_exchange')} SET state = ?, version = ?
        WHERE id = 1 AND version = ?`, params: [stable(recovered), owner.checkpoint, original.version] }])
      if (!updated.meta?.changes) return issue('reconciliation-required')
      await reconcile(accounts, user, cell, owner, true)
      return { reconciled: true }
    }
    let checkpoint = await reconcile(accounts, user, cell, owner, false)
    if (data.action === 'register' || data.action === 'rotate') {
      if (active && data.action === 'register') return active
      const latest = await accounts.prepare('SELECT MAX(version) AS version FROM transfer_keys WHERE address = ?')
        .bind(address).first<{ version: number | null }>()
      const version = (latest?.version ?? 0) + 1
      const [prepared] = await cell.rows(`SELECT key_data FROM ${identity} WHERE version = ?`, [String(version)])
      const stored = prepared ? JSON.parse(String(prepared.key_data)) as StoredTransferKey
        : await generateStoredTransferKey(address, version)
      if (!prepared) await cell.batch([{ sql: `INSERT INTO ${identity} (version, key_data) VALUES (?, ?)`,
        params: [String(version), JSON.stringify(stored)] }])
      await registry.publish(stored.publicKey, version === 1 ? undefined : version - 1, !active && version > 1)
      return stored.publicKey
    }
    if (!active) return issue('active-key-required')
    const [key] = await cell.rows(`SELECT key_data FROM ${identity} WHERE version = ?`, [String(active.version)])
    if (!key) return issue('reconciliation-key-mismatch')
    const stored = JSON.parse(String(key.key_data)) as StoredTransferKey
    if (stored.publicKey.fingerprint !== active.fingerprint) return issue('reconciliation-key-mismatch')
    if (data.action === 'backup-journal') {
      const { version, state } = await base.read()
      if (version !== checkpoint) return issue('reconciliation-required')
      return { file: await protectExchangeRecovery(stored, checkpoint, state) }
    }
    const managed = await d1ExchangeStore(cell, {
      async prepare(version, next) {
        await checkSession()
        if (checkpoint !== version) issue('reconciliation-checkpoint-mismatch')
        const pending = await accounts.prepare(`UPDATE exchange_owners SET pending = ?
          WHERE user_id = ? AND checkpoint = ? AND pending IS NULL AND restoring = 0`).bind(next, user, version).run()
        if (!pending.meta.changes) issue('reconciliation-required')
      },
      async finish(next) {
        const done = await accounts.prepare(`UPDATE exchange_owners SET checkpoint = ?, pending = NULL
          WHERE user_id = ? AND pending = ? AND restoring = 0`).bind(next, user, next).run()
        if (!done.meta.changes) issue('reconciliation-required')
        checkpoint = next
      },
    })
    const authority: ExchangeAuthority = {
      authorize: checkSession,
      key: registry.key,
      async invite(id) {
        const peer = typeof data.peer === 'string' && uuid.test(data.peer) ? data.peer : issue('recipient-address-required')
        const target = await accounts.prepare(`SELECT cells.cell_db_id AS cellId, exchange_owners.restoring AS restoring,
          exchange_owners.checkpoint AS checkpoint, exchange_owners.pending AS pending
          FROM exchange_owners JOIN cells ON cells.user_id = exchange_owners.user_id
          WHERE exchange_owners.address = ?`).bind(peer).first<{ cellId: string; restoring: number; checkpoint: string; pending: string | null }>()
        if (!target || target.restoring || target.pending) return issue('invite-unavailable')
        const peerStore = await d1ExchangeStore(openCell(env, target.cellId))
        const { state, version } = await peerStore.read()
        if (version !== target.checkpoint) return issue('invite-unavailable')
        const invite = state.invites.find(item => item.id === id && item.from.address === address)
        return invite ?? issue('invite-unavailable')
      },
      async disclosure(document) {
        const schema = findBuiltinType(document.type, 2)
        const fields = schema?.fields.filter(field => field.name !== '메모' && Object.hasOwn(document.fields, field.name))
          .map(field => field.name) ?? []
        return { fields, evidence: Object.keys(tradeValues(document.type, document.fields)).filter(field => field !== '근거견적') }
      },
    }
    const exchange = documentExchange(managed, authority, await openStoredTransferKey(stored), user)
    const id = String(data.id ?? '')
    switch (data.action) {
      case 'contact':
      case 'invite': {
        const peer = typeof data.peer === 'string' && uuid.test(data.peer) && await activeKey(accounts, data.peer)
        if (!peer) return issue('peer-key-unavailable')
        if (data.action === 'contact') return exchange.verifyContact(peer, String(data.fingerprint ?? '')).then(() => ({ verified: true }))
        if (data.type !== '견적서' && data.type !== '청구서') return issue('invalid-type')
        return { code: await exchange.issueInvite(peer, data.type, Date.now() + 24 * 60 * 60 * 1000) }
      }
      case 'revoke': return exchange.revokeInvite(id).then(() => ({ revoked: true }))
      case 'preview': return exchange.preview(...sendInput(data))
      case 'seal': return { file: await exchange.seal(...sendInput(data), String(data.confirmation ?? '')) }
      case 'receive': return exchange.receive(typeof data.file === 'string' ? data.file : '')
      case 'inspect': return exchange.inspect(id, data.evidence as EvidenceBook | undefined)
      case 'decide': return { status: await exchange.decide(id, String(data.confirmation ?? ''), data.evidence as EvidenceBook | undefined) }
      case 'receipt': return { file: await exchange.receipt(id) }
      case 'retry': return { file: await exchange.retrieveFile(id) }
      default: return issue('unsupported-action')
    }
  })
}
