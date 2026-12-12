import { transferSupport } from './codec-support'
import { findBuiltinType, lookupInvoiceSchema } from './builtin-types'
import { buildReview, confirmedTrade, reviewVersion, stable, tradeValues, usableTrade, validBook, validReview,
  type EvidenceBook } from './trade-review'
import type { DocumentRecord } from './store'
import { validate, type Candidates } from './validator'
import { protectTransfer, readTransfer, sameTransferKey,
  type PublicTransferKey, type ReceiptStatus, type TransferKey, type TransferType } from './transfer-envelope'

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const digest = /^[a-f0-9]{64}$/
const supported = (type: unknown, version = 2): type is TransferType =>
  transferSupport.some(entry => entry.type.typeName === type && entry.type.typeVersion === version)
const referenceFields = ['근거견적', '견적개정', '거래근거', '원청구', '개정원본']

type Origin = { cell: string; document: string; revision: string }
type PortableDocument = {
  origin: Origin; type: TransferType; version: 2; fields: Candidates
  sourceApproval: { actor: string; at: string; version: string }
  refs: Record<string, Origin>; observations: EvidenceBook
  loss: { excluded: number; unassessed: string[] }
}
export type TransferInvite = {
  id: string; from: PublicTransferKey; to: PublicTransferKey; type: TransferType
  expiresAt: number; consumed?: string; revoked?: true
}
type Entry = {
  peer: PublicTransferKey; invite: string; id: string; hash: string; document: PortableDocument
  status: ReceiptStatus; receipt?: ReceiptStatus; decision?: string; localRevision?: string; localVersion?: string; localId?: string; actor: string; at: number; file?: string
}
type Audit = { action: string; actor: string; at: number; id?: string; hash?: string; reason?: string }
export type ExchangeState = {
  trusts: PublicTransferKey[]; invites: TransferInvite[]; incoming: Entry[]; outgoing: Entry[]; audit: Audit[]
}
export const emptyExchange = (): ExchangeState => ({ trusts: [], invites: [], incoming: [], outgoing: [], audit: [] })

export type ExchangeStore = {
  read(): Promise<{ version: string; state: ExchangeState }>
  commit(version: string, state: ExchangeState, document?: DocumentRecord): Promise<boolean>
  readDocument(id: string, revision?: string): Promise<DocumentRecord | undefined>
}
export type ExchangeAuthority = {
  key(address: string, version: number): Promise<PublicTransferKey>
  invite(id: string): Promise<TransferInvite>
  authorize(action: 'manage' | 'send' | 'receive' | 'confirm'): Promise<void>
  disclosure(document: DocumentRecord): Promise<{ fields: string[]; evidence: string[] }>
}

export function canExchangeDocument(document: DocumentRecord | undefined): document is DocumentRecord & { type: TransferType } {
  return !!document && document.typeVersion !== undefined && (supported(document.type, document.typeVersion) ||
    document.type === lookupInvoiceSchema.type_name && document.typeVersion === lookupInvoiceSchema.type_version) && !document.pendingRevision
    && usableTrade(document.type, document.fields, document.review)
}

function validatePortable(value: unknown): PortableDocument {
  const doc = value as PortableDocument
  if (!doc || !supported(doc.type) || doc.version !== 2 || !doc.origin || !uuid.test(doc.origin.cell)
    || !digest.test(doc.origin.document) || !digest.test(doc.origin.revision)
    || !doc.sourceApproval || !digest.test(doc.sourceApproval.version)
    || typeof doc.sourceApproval.actor !== 'string' || !Number.isFinite(Date.parse(doc.sourceApproval.at))
    || !doc.loss || !Number.isSafeInteger(doc.loss.excluded) || doc.loss.excluded < 0
    || !Array.isArray(doc.loss.unassessed) || !doc.loss.unassessed.every(item => typeof item === 'string')
    || !doc.fields || !doc.refs || !validBook(doc.observations)) throw new Error('invalid-document')
  const schema = findBuiltinType(doc.type, 2)!
  if (doc.type === '청구서') {
    const quote = doc.refs.근거견적
    if (!quote || stable(quote) !== stable(doc.refs.거래근거)
      || doc.refs.견적개정 && stable(quote) !== stable(doc.refs.견적개정)) throw new Error('different-trade')
  }
  const refNames = Object.keys(doc.refs)
  if (Object.keys(doc.fields).some(name => !schema.fields.some(field => field.name === name && field.type !== 'ref'))
    || refNames.some(name => !referenceFields.includes(name)
      || !schema.fields.some(field => field.name === name && field.type === 'ref')
      || !uuid.test(doc.refs[name]?.cell) || !digest.test(doc.refs[name]?.document) || !digest.test(doc.refs[name]?.revision))
    || validate(schema.fields, { ...doc.fields, ...Object.fromEntries(refNames.map(name => [name, 'doc:' + crypto.randomUUID()])) }).length
    || doc.fields.상태 === '작성중' || doc.fields.상태 === '취소') throw new Error('invalid-document')
  const values = tradeValues(doc.type, doc.fields)
  if (Object.entries(doc.observations).some(([field, records]) => !Object.hasOwn(values, field)
    || records.some(record => stable(record.value) !== stable(values[field])))) throw new Error('invalid-observation')
  return doc
}

export function documentExchange(store: ExchangeStore, authority: ExchangeAuthority, key: TransferKey,
  actor: string, now = Date.now) {
  const mine = key.publicKey
  function audit(state: ExchangeState, action: string, entry?: Entry, reason?: string) {
    state.audit.push({ action, actor, at: now(), id: entry?.id, hash: entry?.hash, reason })
  }
  async function update<T>(change: (state: ExchangeState) => Promise<{ result: T; document?: DocumentRecord }>) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const { version, state } = await store.read()
      const next = await change(state)
      if (await store.commit(version, state, next.document)) return next.result
    }
    throw new Error('concurrent-update')
  }
  async function fresh(peer: PublicTransferKey) {
    const [own, other] = await Promise.all([authority.key(mine.address, mine.version), authority.key(peer.address, peer.version)])
    if (!sameTransferKey(own, mine) || !sameTransferKey(other, peer)) throw new Error('key-changed')
  }
  function trusted(state: ExchangeState, peer: PublicTransferKey) {
    if (!state.trusts.some(item => sameTransferKey(item, peer))) throw new Error('unverified-contact')
  }
  async function origin(document: DocumentRecord): Promise<Origin> {
    const id = await reviewVersion([mine.address, document.id])
    return { cell: mine.address, document: id, revision: await reviewVersion([id, document.revisionId ?? 'base']) }
  }
  async function references(entry: Entry, state: ExchangeState) {
    const fields = { ...entry.document.fields }
    const blocked: string[] = []
    for (const [field, source] of Object.entries(entry.document.refs)) {
      const mapped = state.incoming.find(item => item.status === 'confirmed' && item.peer.address === entry.peer.address
        && stable(item.document.origin) === stable(source))
      const sent = state.outgoing.find(item => item.peer.address === entry.peer.address
        && stable(item.document.origin) === stable(source))
      const local = mapped ?? sent
      const id = local?.localId
      if (!id) { blocked.push(field); continue }
      const [root, snapshot] = await Promise.all([store.readDocument(id), store.readDocument(id, local.localRevision)])
      if (!canExchangeDocument(root) || !canExchangeDocument(snapshot) || snapshot.review?.version !== local.localVersion) {
        blocked.push(field)
        continue
      }
      const expected = field === '원청구' ? '청구서' : '견적서'
      if (snapshot.type !== expected) { blocked.push(field); continue }
      if (field === '견적개정' && !snapshot.revisionId) continue
      fields[field] = 'doc:' + (field === '견적개정' ? snapshot.revisionId : id)
      if (field === '근거견적' && snapshot.revisionId) fields.견적개정 = 'doc:' + snapshot.revisionId
    }
    return { fields, blocked }
  }
  async function preview(id: string, revision: string | undefined, code: string, selected: string[]) {
    await authority.authorize('send')
    if (!uuid.test(code)) throw new Error('invalid-invite')
    const [{ state }, invitation, source, head] = await Promise.all([
      store.read(), authority.invite(code), store.readDocument(id, revision), store.readDocument(id),
    ])
    if (!canExchangeDocument(source) || !canExchangeDocument(head) || !source.review
      || !validReview(source.review, tradeValues(source.type, source.fields))
      || source.review.version !== await reviewVersion(source.fields)) throw new Error('not-confirmed')
    const peer = invitation.to
    if (!sameTransferKey(invitation.from, mine) || invitation.type !== source.type || invitation.revoked
      || invitation.consumed || invitation.expiresAt <= now()) throw new Error('invalid-invite')
    trusted(state, peer)
    await fresh(peer)
    const permit = await authority.disclosure(source)
    if (new Set(selected).size !== selected.length || selected.some(field => !permit.fields.includes(field) || !Object.hasOwn(source.fields, field))) {
      throw new Error('field-not-approved')
    }
    const candidates = findBuiltinType(source.type, 2)!.fields
    const fields: Candidates = {}
    const refs: Record<string, Origin> = {}
    for (const field of candidates) {
      if (!selected.includes(field.name)) continue
      const value = source.fields[field.name]
      if (field.type === 'ref') {
        if (typeof value !== 'string' || !value.startsWith('doc:')) throw new Error('invalid-reference')
        const root = field.name === '견적개정' ? String(source.fields.근거견적).slice(4) : value.slice(4)
        const pin = ['근거견적', '거래근거', '견적개정'].includes(field.name)
          ? (typeof source.fields.견적개정 === 'string' ? source.fields.견적개정.slice(4) : 'base') : 'base'
        const snapshot = await store.readDocument(root, pin)
        if (!canExchangeDocument(snapshot)) throw new Error('invalid-reference')
        const received = state.incoming.find(item => item.localId === root && item.status === 'confirmed'
          && item.peer.address === peer.address && item.localVersion === snapshot.review?.version
          && (item.localRevision ?? 'base') === pin)
        if (!received && !state.outgoing.some(item => item.localId === root && item.peer.address === peer.address
          && item.localVersion === snapshot.review?.version && (item.localRevision ?? 'base') === pin)) {
          throw new Error('reference-not-exchanged')
        }
        refs[field.name] = received?.document.origin ?? await origin(snapshot)
      } else Object.defineProperty(fields, field.name, { value, enumerable: true })
    }
    const values = tradeValues(source.type, fields)
    // A partial provenance graph is display-only. The recipient verifies independent sources locally.
    const observations = Object.fromEntries(Object.entries(source.review.fields)
      .filter(([name]) => permit.evidence.includes(name) && Object.hasOwn(values, name))
      .map(([name, row]) => [name, row.evidence.filter(item => item.source.kind !== 'calculation')]))
    const document = validatePortable({
      origin: await origin(source), type: source.type, version: 2, fields, refs, observations,
      sourceApproval: { ...source.review.approved,
        actor: await reviewVersion([mine.address, peer.address, source.review.approved.actor]),
        version: source.review.version },
      loss: { excluded: Object.keys(source.fields).length - selected.length,
        unassessed: ['외부 관측의 독립성은 수신 측에서 검증'] },
    })
    return { document, invitation, confirmation: await reviewVersion([document, invitation, actor, head.review?.version, permit]),
      localVersion: source.review.version, localRevision: source.revisionId ?? 'base' }
  }

  return {
    async verifyContact(peer: PublicTransferKey, checkedFingerprint: string) {
      await authority.authorize('manage')
      await fresh(peer)
      if (checkedFingerprint !== peer.fingerprint || peer.address === mine.address) throw new Error('fingerprint-mismatch')
      await update(async state => {
        state.trusts = [...state.trusts.filter(item => item.address !== peer.address), peer]
        audit(state, 'contact-verified')
        return { result: undefined }
      })
    },
    async issueInvite(peer: PublicTransferKey, type: TransferType, expiresAt: number) {
      await authority.authorize('manage')
      await fresh(peer)
      if (!supported(type) || !Number.isSafeInteger(expiresAt) || expiresAt <= now()) throw new Error('invalid-expiry')
      return update(async state => {
        trusted(state, peer)
        const invitation = { id: crypto.randomUUID(), from: peer, to: mine, type, expiresAt }
        state.invites.push(invitation)
        audit(state, 'invite-issued')
        return { result: invitation.id }
      })
    },
    async revokeInvite(code: string) {
      await authority.authorize('manage')
      await update(async state => {
        const invite = state.invites.find(item => item.id === code)
        if (!invite) throw new Error('unknown-invite')
        invite.revoked = true
        audit(state, 'invite-revoked')
        return { result: undefined }
      })
    },
    preview,
    async seal(id: string, revision: string | undefined, code: string, selected: string[], confirmation: string) {
      return update(async state => {
        const input = await preview(id, revision, code, selected)
        if (input.confirmation !== confirmation) throw new Error('stale-preview')
        const peer = input.invitation.to
        trusted(state, peer)
        const existing = state.outgoing.find(item => item.invite === code)
        if (existing) {
          if (stable(input.document) !== stable(existing.document)) throw new Error('invite-already-used')
          audit(state, 'file-store-requested', existing)
          return { result: existing.file! }
        }
        const transferId = crypto.randomUUID()
        const { file, hash } = await protectTransfer({ kind: 'document', id: transferId, from: mine.address,
          to: peer.address, issuedAt: now(), invite: code, expiresAt: input.invitation.expiresAt,
          document: input.document }, key, peer)
        if ((await preview(id, revision, code, selected)).confirmation !== confirmation) throw new Error('stale-preview')
        const entry: Entry = { peer, invite: code, id: transferId, hash, document: input.document,
          file, status: 'received', localId: id, localVersion: input.localVersion, localRevision: input.localRevision, actor, at: now() }
        state.outgoing.push(entry)
        audit(state, 'approved', entry)
        audit(state, 'sealed', entry)
        audit(state, 'file-store-requested', entry)
        return { result: file }
      })
    },
    async retrieveFile(id: string) {
      await authority.authorize('send')
      return update(async state => {
        const entry = state.outgoing.find(item => item.id === id)
        if (!entry?.file) throw new Error('unknown-transfer')
        await fresh(entry.peer)
        const invitation = await authority.invite(entry.invite)
        if (invitation.revoked || invitation.expiresAt <= now()) throw new Error('invite-unavailable')
        const source = await store.readDocument(entry.localId!, entry.localRevision)
        if (!canExchangeDocument(source) || !canExchangeDocument(await store.readDocument(source.id))) throw new Error('not-confirmed')
        const permit = await authority.disclosure(source)
        if ([...Object.keys(entry.document.fields), ...Object.keys(entry.document.refs)].some(name => !permit.fields.includes(name))
          || Object.keys(entry.document.observations).some(name => !permit.evidence.includes(name))) throw new Error('field-not-approved')
        audit(state, 'file-store-requested', entry)
        return { result: entry.file }
      })
    },
    async receive(file: string) {
      await authority.authorize('receive')
      let input: Awaited<ReturnType<typeof readTransfer>>
      try {
        input = await readTransfer(file, key, authority.key)
        await fresh(input.sender)
      } catch {
        await update(async state => { audit(state, 'authentication-failed'); return { result: undefined } })
        throw new Error('envelope-authentication-failed')
      }
      const { payload, hash, sender } = input
      if (!uuid.test(payload.id) || !Number.isSafeInteger(payload.issuedAt) || payload.issuedAt > now()) {
        throw new Error('invalid-transfer')
      }
      return update(async state => {
        trusted(state, sender)
        await fresh(sender)
        if (payload.kind === 'receipt') {
          const entry = state.outgoing.find(item => item.id === payload.id && item.hash === payload.documentHash
            && sameTransferKey(item.peer, sender))
          if (!entry || !['received', 'rejected', 'confirmed'].includes(payload.status)) throw new Error('unknown-receipt')
          if (entry.receipt && entry.receipt !== 'received' && payload.status !== 'received' && entry.receipt !== payload.status) {
            throw new Error('receipt-conflict')
          }
          if (!entry.receipt || entry.receipt === 'received') {
            if (entry.receipt !== payload.status) audit(state, 'receipt-' + payload.status, entry)
            entry.receipt = payload.status
          }
          return { result: { id: entry.id, status: entry.receipt } }
        }
        if (payload.kind !== 'document') throw new Error('unsupported-kind')
        const doc = validatePortable(payload.document)
        if (doc.origin.cell !== payload.from) throw new Error('invalid-origin')
        const invite = state.invites.find(item => item.id === payload.invite)
        if (!invite || !sameTransferKey(invite.from, sender) || !sameTransferKey(invite.to, mine)
          || invite.type !== doc.type || invite.expiresAt !== payload.expiresAt
          || payload.issuedAt >= payload.expiresAt) throw new Error('invalid-invite')
        const existing = state.incoming.find(item => item.id === payload.id && item.peer.address === sender.address)
        if (existing) {
          const conflict = existing.hash !== hash
          if (!conflict || !state.audit.some(item => item.action === 'conflict' && item.id === payload.id && item.hash === hash)) {
            audit(state, conflict ? 'conflict' : 'duplicate', { ...existing, hash })
          }
          return { result: { id: existing.id, status: conflict ? 'conflict' : existing.status } }
        }
        if (invite.revoked || invite.consumed || invite.expiresAt <= now()) throw new Error('invite-unavailable')
        if (state.incoming.some(item => item.id === payload.id)) throw new Error('transfer-id-in-use')
        const prior = state.incoming.find(item => stable(item.document.origin) === stable(doc.origin))
        if (prior) {
          if (stable(prior.document) !== stable(doc)) throw new Error('changed-copy-review-required')
          invite.consumed = prior.id
          audit(state, 'duplicate', prior)
          return { result: { id: prior.id, status: prior.status } }
        }
        const entry: Entry = { peer: sender, invite: invite.id, id: payload.id, hash, document: doc,
          status: 'received', actor, at: now() }
        invite.consumed = entry.id
        state.incoming.push(entry)
        audit(state, 'received', entry)
        const { blocked } = await references(entry, state)
        audit(state, 'held', entry, blocked.length ? 'unresolved-reference' : 'local-evidence-required')
        return { result: { id: entry.id, status: entry.status } }
      })
    },
    async inspect(id: string, evidence?: EvidenceBook) {
      await authority.authorize('receive')
      const { state } = await store.read()
      const entry = state.incoming.find(item => item.id === id)
      if (!entry) throw new Error('unknown-transfer')
      const resolved = await references(entry, state)
      if (evidence !== undefined && !validBook(evidence)) throw new Error('invalid-evidence')
      return { document: entry.document, status: entry.status, ...resolved, evidence,
        hold: resolved.blocked.length ? 'unresolved-reference' : evidence === undefined ? 'local-evidence-required' : undefined,
        confirmation: await reviewVersion([entry.hash, resolved, evidence ?? null, actor]) }
    },
    async decide(id: string, confirmation: string, evidence?: EvidenceBook) {
      await authority.authorize('confirm')
      return update(async state => {
        const entry = state.incoming.find(item => item.id === id)
        if (!entry) throw new Error('unknown-transfer')
        if (entry.status !== 'received') {
          if (entry.decision !== await reviewVersion([confirmation, evidence ?? null, actor])) throw new Error('already-decided')
          return { result: entry.status }
        }
        await fresh(entry.peer)
        if (!state.invites.some(item => item.id === entry.invite && item.consumed === entry.id && !item.revoked)) {
          throw new Error('invite-revoked')
        }
        const resolved = await references(entry, state)
        if (confirmation !== await reviewVersion([entry.hash, resolved, evidence ?? null, actor])) throw new Error('stale-confirmation')
        entry.decision = await reviewVersion([confirmation, evidence ?? null, actor])
        if (evidence === undefined) {
          entry.status = 'rejected'
          audit(state, 'rejected', entry)
          return { result: entry.status }
        }
        if (resolved.blocked.length) throw new Error('unresolved-reference')
        if (!validBook(evidence)) throw new Error('invalid-evidence')
        const { fields } = resolved
        const type = entry.document.type
        const version = await reviewVersion(fields)
        const at = new Date(now()).toISOString()
        const values = tradeValues(type, fields)
        const review = buildReview(type, fields, { evidence }, Object.keys(values), [], actor, at, version)
        if (!confirmedTrade(type, fields, review) || !validReview(review, values)) throw new Error('unconfirmed-fields')
        const document = { id: crypto.randomUUID(), type, fields, review, typeVersion: 2, createdAt: at, updatedAt: at }
        await authority.authorize('confirm')
        await fresh(entry.peer)
        entry.status = 'confirmed'
        entry.localId = document.id
        entry.localVersion = version
        entry.localRevision = 'base'
        entry.actor = actor
        entry.at = now()
        audit(state, 'confirmed', entry)
        return { result: entry.status, document }
      })
    },
    async receipt(id: string) {
      await authority.authorize('receive')
      const { state } = await store.read()
      const entry = state.incoming.find(item => item.id === id)
      if (!entry) throw new Error('unknown-transfer')
      await fresh(entry.peer)
      return (await protectTransfer({ kind: 'receipt', id, documentHash: entry.hash, status: entry.status,
        from: mine.address, to: entry.peer.address, issuedAt: now() }, key, entry.peer)).file
    },
  }
}
