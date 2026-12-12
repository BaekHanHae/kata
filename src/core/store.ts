import { lookupInvoiceSchema } from './builtin-types'
import { codecCandidate, codecConfirmation, codecDraftReview, type CodecDraftReview } from './codec-review'
import { codecSubmissionV2, validateCodecSubmission, type CodecSubmissionPin } from './codec-submission'
import { pluginCatalog, xlsxRelease } from './plugin-store'
import { invoiceBalance, invoiceHeads, invoiceMoneyIssue, parsePayment, paymentIssue, type Payment } from './invoice-money'
import { emptyExchange, type ExchangeState, type ExchangeStore } from './document-exchange'
import { generateTransferKey, type TransferKey } from './transfer-envelope'
import { calculatedTax, taxIssue, buildReview, cellEvidenceIssue, confirmedTrade, reviewVersion, stable, tradeType, tradeValues, usableTrade, validReview, type Candidate, type EvidenceBook, type Review } from './trade-review'
import { tradeIssue } from './trade-relations'
import projectSeed from '../../project-kata.json'
import { prepareArchiveImport } from './cell-archive'
import { canonicalFields, documentRefs, localSeedId } from './sync-documents'
import { customDefinitionType, customDocumentType, definitionError, latestDefinitions, normalizedName, readDefinition, type CustomDefinition } from './custom-type'
import { searchEntries, toSearchEntry, type SearchEntry, type SearchQuery } from './document-search'
import { draftSchemas, estimateSchema, projectSchema, validate, type Candidates, type DraftType } from './validator'
import { compareRevisions, revisionData, revisionRecordIssues, revisionTransitionIssue, revisionType, snapshotDocument, type RevisionReason } from './revision'

export type DocumentRecord = {
  id: string
  type: string
  fields: Candidates
  createdAt: string
  updatedAt: string
  revisionId?: string
  pendingRevision?: 1
  review?: Review
  typeVersion?: number
}

const dbName = 'kata-local'
const storeName = 'documents'
const indexName = 'index_values'
const headName = 'revision_heads'
const exchangeName = 'document_exchange'
const paymentsName = 'invoice_payments'
const codecDraftsName = 'codec_drafts'

export class MissingEstimateError extends Error {}

export function estimateReference(record: DocumentRecord) {
  return `doc:${record.id}`
}

export function matchEstimate(records: DocumentRecord[], hint?: string) {
  if (!hint) return undefined
  const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()
  const query = normalize(hint)
  const find = (term: string) => records.filter(record => record.type === estimateSchema.type_name && usableTrade(record.type, record.fields, record.review) &&
    [record.fields.건명, record.fields.거래처].some(value =>
      term && normalize(String(value ?? '')).includes(term)))
  const full = find(query)
  const shortened = query.replace(/\s+(?:견적서|견적)$/, '')
  const matches = full.length || shortened === query ? full : find(shortened)
  return matches.length === 1 ? matches[0] : undefined
}

function openDatabase(accountId?: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(accountId ? `${dbName}-account-${accountId}` : dbName, 7)
    request.onupgradeneeded = event => {
      const db = request.result
      const store = event.oldVersion === 0 ? db.createObjectStore(storeName, { keyPath: 'id' })
        : request.transaction!.objectStore(storeName)
      const upgrade = request.transaction!
      const index = event.oldVersion < 2 ? db.createObjectStore(indexName, { keyPath: 'id' }) : upgrade.objectStore(indexName)
      const heads = event.oldVersion < 3 ? db.createObjectStore(headName) : upgrade.objectStore(headName)
      if (event.oldVersion < 3) {
        store.createIndex('type', 'type')
        store.createIndex('revisionRoot', 'fields.원본')
        store.createIndex('pendingRevision', 'pendingRevision')
      }
      if (event.oldVersion < 5) db.createObjectStore(exchangeName)
      if (event.oldVersion < 6) db.createObjectStore(paymentsName, { keyPath: 'id' })
      if (event.oldVersion < 7) db.createObjectStore(codecDraftsName)
      if (event.oldVersion > 0 && event.oldVersion < 4) {
        const all = store.getAll()
        all.onsuccess = () => {
          const records = all.result as DocumentRecord[]
          const latest = new Map<string, DocumentRecord>()
          for (const item of records) {
            if (item.type !== revisionType || item.pendingRevision && accountId) continue
            const root = revisionData(item.fields).원본.slice(4)
            const prior = latest.get(root)
            if (!prior || compareRevisions(prior, item) < 0) latest.set(root, item)
          }
          index.clear()
          heads.clear()
          for (const [id, head] of latest) heads.put(head, id)
          for (const root of records) {
            if (root.type === revisionType || root.type === customDefinitionType) continue
            const record = snapshotDocument(root, latest.get(root.id))
            if (usableTrade(record.type, record.fields, record.review)) index.put(toSearchEntry(record))
          }
        }
      }
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

async function transaction<T>(
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => IDBRequest<T>,
  accountId?: string,
): Promise<T> {
  const database = await openDatabase(accountId)
  try {
    return await new Promise((resolve, reject) => {
      const tx = database.transaction([storeName, indexName, headName, exchangeName, paymentsName, codecDraftsName], mode)
      const request = run(tx)
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error ?? request.error ?? new Error('IndexedDB transaction aborted'))
    })
  } finally {
    database.close()
  }
}

function writeRecord(tx: IDBTransaction, record: DocumentRecord, replace = false) {
  const store = tx.objectStore(storeName)
  const request = replace ? store.put(record) : store.add(record)
  const index = (document: DocumentRecord) => {
    if (usableTrade(document.type, document.fields, document.review)) tx.objectStore(indexName).put(toSearchEntry(document))
    else tx.objectStore(indexName).delete(document.id)
  }
  if (record.type === revisionType) {
    if (record.pendingRevision) return request
    const rootId = revisionData(record.fields).원본.slice(4)
    const heads = tx.objectStore(headName)
    const head = heads.get(rootId)
    head.onsuccess = () => {
      if (head.result && compareRevisions(head.result, record) >= 0) return
      const root = store.get(rootId)
      root.onsuccess = () => {
        if (!root.result) return
        heads.put(record, rootId)
        index(snapshotDocument(root.result, record))
      }
    }
    return request
  }
  if (record.type !== customDefinitionType) index(record)
  return request
}

export async function getDocument(id: string, accountId?: string): Promise<DocumentRecord | undefined> {
  const [root, head] = await Promise.all([
    transaction('readonly', tx => tx.objectStore(storeName).get(id), accountId),
    transaction('readonly', tx => tx.objectStore(headName).get(id), accountId),
  ])
  return root && snapshotDocument(root, head)
}

export async function searchDocuments(query: SearchQuery, accountId?: string) {
  const entries: SearchEntry[] = await transaction('readonly', tx => tx.objectStore(indexName).getAll(), accountId)
  return searchEntries(entries, query)
}

export type LocalApproval = { candidate: Candidate; selected: string[]; individual: string[]; id?: string; version?: string; invoiceLookups?: boolean }
export type GuestCodecDraft = { id: string; type: string; fields: Candidates; candidate: Candidate; codec: CodecDraftReview; version: string }

function guestCodecGrant(): CodecSubmissionPin {
  const { manifest, descriptor } = pluginCatalog[0]
  return { codecId: xlsxRelease.id, implementationVersion: xlsxRelease.version, releaseHash: xlsxRelease.hash,
    descriptorVersion: descriptor.descriptorVersion, contract: codecSubmissionV2, operation: 'create', direction: 'output',
    target: { kind: 'builtin', ...manifest.targetTypes[0] } }
}

export async function submitGuestCodecDraft(input: unknown, replace?: { id: string; version: string }): Promise<GuestCodecDraft> {
  const checked = validateCodecSubmission(input, [guestCodecGrant()])
  if (!checked.valid) throw new Error(checked.reason)
  const { result } = checked
  if (result.outcome !== 'proposal' || result.proposal.kind !== 'create') throw new Error('result-outside-registration')
  const { fields } = result.proposal
  const type = checked.selection.target.typeName
  if (validate(estimateSchema.fields, fields).length) throw new Error('invalid-candidate-fields-or-reference')
  const candidate = codecCandidate(result, new Date().toISOString())
  if (!candidate) throw new Error('invalid-codec-observations')
  const id = replace?.id ?? 'codec-' + result.attemptId.slice(3)
  const codec = await codecDraftReview(result.lossReport)
  const version = await reviewVersion([type, fields, candidate, codec])
  const payload = canonicalFields({ result, replace })
  const draft = { id, type, fields, candidate, codec, version }
  let outcome: GuestCodecDraft | undefined
  let reason = 'draft-conflict'
  await transaction('readwrite', tx => {
    const drafts = tx.objectStore(codecDraftsName)
    const attempt = drafts.get(result.attemptId)
    attempt.onsuccess = () => {
      if (attempt.result) {
        if (attempt.result.payload === payload) outcome = attempt.result.draft
        else reason = 'attempt-conflict'
        return
      }
      const prior = drafts.get(id)
      prior.onsuccess = () => {
        if (replace ? prior.result?.version !== replace.version : !!prior.result) {
          if (replace) reason = 'stale-codec-draft'
          return
        }
        drafts.put(draft, id)
        drafts.add({ payload, draft }, result.attemptId)
        outcome = draft
      }
    }
    return attempt
  })
  if (!outcome) throw new Error(reason)
  return outcome
}

export async function listGuestCodecDrafts(): Promise<GuestCodecDraft[]> {
  const rows = await transaction('readonly', tx => tx.objectStore(codecDraftsName).getAll())
  return rows.filter((row): row is GuestCodecDraft => !!row.codec)
}

export async function confirmGuestCodecDraft(draft: GuestCodecDraft, additional: EvidenceBook, selected: string[], individual: string[]) {
  const evidence = { ...draft.candidate.evidence }
  for (const [key, claims] of Object.entries(additional)) {
    Object.defineProperty(evidence, key, { value: [...(Object.hasOwn(evidence, key) ? evidence[key] : []), ...claims], enumerable: true })
  }
  return saveDocument('estimate', draft.fields, undefined, { id: draft.id, candidate: { evidence }, selected, individual }, draft)
}


export async function saveDocument(kind: DraftType, candidates: Candidates, accountId?: string,
  approval?: LocalApproval, codecDraft?: GuestCodecDraft): Promise<DocumentRecord> {
  const schema = kind === 'invoice' && approval?.invoiceLookups ? lookupInvoiceSchema : draftSchemas[kind]
  const validationSchema = kind === 'invoice' ? lookupInvoiceSchema : schema
  const issues = validate(validationSchema.fields, candidates)
  if (issues.some(issue => issue.code === 'read-only')) throw new Error('Lookup fields are read-only')
  if (!approval || issues.length) throw new Error('Invalid or unconfirmed document')
  const fields = Object.fromEntries(schema.fields.filter(({ name }) => name in candidates)
    .map(({ name }) => [name, candidates[name]]))
  if (tradeType(schema.type_name)) {
    if (!codecDraft) fields.소비세 ??= calculatedTax(schema.type_name, fields)
    const issue = taxIssue(schema.type_name, fields)
    if (issue) throw new Error(issue)
  }
  const version = await reviewVersion(fields)
  if (approval.version && approval.version !== version) throw new Error('stale-confirmation')
  const at = new Date().toISOString()
  const review = buildReview(schema.type_name, fields, approval.candidate, approval.selected, approval.individual,
    accountId ?? 'guest', at, version)
  if (codecDraft) {
    const decision = codecConfirmation(codecDraft.codec, schema.type_name, fields, approval.candidate.evidence, approval.selected)
    if ('reason' in decision) throw new Error(decision.reason)
    review.codecApproval = decision.approval
    review.draftApproval = { version: codecDraft.version, actor: 'guest', at,
      request: await reviewVersion([approval.selected, approval.individual, approval.candidate.evidence]) }
  }
  if (!validReview(review, tradeValues(schema.type_name, fields)) || !confirmedTrade(schema.type_name, fields, review)) throw new Error('unconfirmed-fields')
  const record: DocumentRecord = { id: approval.id ?? crypto.randomUUID(), type: schema.type_name,
    fields, createdAt: at, updatedAt: at, review, typeVersion: schema.type_version }
  let error = 'save'
  let saved: DocumentRecord | undefined
  await transaction('readwrite', tx => {
    const lookup = tx.objectStore(storeName).getAll()
    const save = () => {
      const records = lookup.result as DocumentRecord[]
      const existing = records.find(item => item.id === record.id)
      if (existing) {
        if (existing.type === record.type && existing.review?.version === version
          && stable(existing.review.conversion) === stable(review.conversion)) saved = existing
        else error = 'conflict'
        return
      }
      const issue = cellEvidenceIssue(review, new Map(records.map(item => [item.id, item]))) ?? tradeIssue(record, new Map(records.map(item => [item.id, item])))
      if (issue) { error = issue; return }
      checkLocalInvoiceMoney(tx, record, records, issue => {
        if (issue) { error = issue; return }
        writeRecord(tx, record)
        if (codecDraft) tx.objectStore(codecDraftsName).delete(codecDraft.id)
        saved = record
      })
    }
    lookup.onsuccess = () => {
      if (!codecDraft) { save(); return }
      const pending = tx.objectStore(codecDraftsName).get(codecDraft.id)
      pending.onsuccess = () => {
        if (canonicalFields(pending.result) !== canonicalFields(codecDraft)) { error = 'stale-confirmation'; return }
        save()
      }
    }
    return lookup
  }, accountId)
  if (!saved) {
    if (error === 'estimate-reference') throw new MissingEstimateError(error)
    throw new Error(error)
  }
  return saved
}

export async function seedProjectOverview(accountId?: string) {
  const { type, ...fields } = projectSeed
  if (type !== projectSchema.type_name || validate(projectSchema.fields, fields).length) return false
  const id = localSeedId
  await transaction('readwrite', tx => {
    const existing = tx.objectStore(storeName).getKey(id)
    existing.onsuccess = () => {
      if (existing.result !== undefined) return
      const now = new Date().toISOString()
      const record: DocumentRecord = { id, type, fields, createdAt: now, updatedAt: now }
      writeRecord(tx, record)
    }
    return existing
  }, accountId)
  return true
}

export async function listDocuments(accountId?: string): Promise<DocumentRecord[]> {
  const records: DocumentRecord[] = await transaction('readonly', tx => tx.objectStore(storeName).getAll(), accountId)
  return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function listBaseDocuments(accountId?: string) {
  const ranges = [IDBKeyRange.upperBound(revisionType, true), IDBKeyRange.lowerBound(revisionType, true)]
  return (await Promise.all(ranges.map(range => transaction('readonly',
    tx => tx.objectStore(storeName).index('type').getAll(range), accountId)))).flat() as DocumentRecord[]
}

export async function listVisibleDocuments(accountId?: string) {
  const [roots, heads] = await Promise.all([
    listBaseDocuments(accountId), transaction('readonly', tx => tx.objectStore(headName).getAll(), accountId),
  ])
  const latest = new Map((heads as DocumentRecord[]).map(head => [revisionData(head.fields).원본.slice(4), head]))
  return roots.map(root => snapshotDocument(root, latest.get(root.id))).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function listRevisionHistory(id: string, accountId?: string) {
  const [root, history] = await Promise.all([
    transaction('readonly', tx => tx.objectStore(storeName).get(id), accountId),
    transaction('readonly', tx => tx.objectStore(storeName).index('revisionRoot').getAll(`doc:${id}`), accountId),
  ])
  return { root: root as DocumentRecord, revisions: (history as DocumentRecord[]).filter(item => item.type === revisionType).sort(compareRevisions) }
}

export function pendingRevisions(accountId: string): Promise<DocumentRecord[]> {
  return transaction('readonly', tx => tx.objectStore(storeName).index('pendingRevision').getAll(1), accountId)
}

export async function confirmRevisions(records: DocumentRecord[], accountId: string) {
  if (!records.length) return
  await transaction('readwrite', tx => {
    let request: IDBRequest | undefined
    for (const { pendingRevision: _, ...record } of [...records].sort(compareRevisions)) request = writeRecord(tx, record, true)
    return request!
  }, accountId)
}

export async function saveRevision(document: DocumentRecord, snapshot: Candidates, reason?: RevisionReason, accountId?: string, mergeId?: string, approval?: LocalApproval) {
  let saved: DocumentRecord | undefined
  const priorCodec = !accountId ? document.review?.codecApproval : undefined
  if (tradeType(document.type) && snapshot.상태 !== '취소') {
    const tax = calculatedTax(document.type, snapshot)
    if (tax === undefined) throw new Error('tax-calculation')
    snapshot = { ...snapshot, 소비세: tax }
  }
  const version = await reviewVersion(snapshot)
  if (approval?.version && approval.version !== version) throw new Error('stale-confirmation')
  const at = new Date().toISOString()
  const changed = Object.entries(tradeValues(document.type, snapshot)).filter(([key, value]) =>
    stable(value) !== stable(document.review?.fields[key]?.value)).map(([key]) => key)
  if (changed.length && !approval) throw new Error('unconfirmed-fields')
  const review = buildReview(document.type, snapshot, approval?.candidate ?? { evidence: {} },
    approval?.selected ?? changed, approval?.individual ?? changed, accountId ?? 'guest', at, version, document.review)
  if (priorCodec) {
    const prior = await transaction('readonly', tx => tx.objectStore(codecDraftsName).get(priorCodec.attemptId))
    const codec: CodecDraftReview | undefined = prior?.draft?.codec
    if (!codec || codec.reportId !== priorCodec.reportId) throw new Error('stale-confirmation')
    const evidence = Object.fromEntries(Object.entries(review.fields).map(([key, claim]) => [key, claim.evidence]))
    const base = document.revisionId ?? document.id
    const decision = codecConfirmation(codec, document.type, snapshot, evidence, Object.keys(review.fields), base)
    if ('reason' in decision) throw new Error(decision.reason)
    review.codecApproval = decision.approval
    review.draftApproval = { actor: 'guest', at, version: await reviewVersion([snapshot, codec.reportId, base]),
      request: await reviewVersion(approval ?? {}) }
  }
  if (!validReview(review, tradeValues(document.type, snapshot)) || !confirmedTrade(document.type, snapshot, review)) throw new Error('unconfirmed-fields')
  let error = priorCodec ? 'stale-base-revision' : 'conflict'
  await transaction('readwrite', tx => {
    const store = tx.objectStore(storeName)
    const head = tx.objectStore(headName).get(document.id)
    head.onsuccess = () => {
      const parent: DocumentRecord | undefined = head.result
      if (parent?.id !== document.revisionId) return
      const fields = {
        원본: `doc:${document.id}`, 이전: `doc:${parent?.id ?? document.id}`,
        차수: (parent ? revisionData(parent.fields).차수 : 1) + 1,
        작성자: accountId ?? 'guest', 타입: document.type, 값: snapshot, ...(reason ? { 사유: reason } : {}),
        ...(mergeId ? { 합친개정: `doc:${mergeId}` } : {}),
      }
      if (revisionRecordIssues(fields).length) { error = 'invalid'; return }
      const record = { ...customRecord(revisionType, fields), review, ...(accountId ? { pendingRevision: 1 as const } : {}) }
      const refs = documentRefs(record.type, record.fields)
      let remaining = refs.length
      let valid = true
      let merged: DocumentRecord | undefined
      for (const ref of refs) {
        const target = store.get(ref.to)
        target.onsuccess = () => {
          const expectedEstimate = document.type === '청구서' && ref.field === 'snapshot:근거견적'
          if (!target.result || target.result.id === localSeedId || (expectedEstimate && target.result.type !== estimateSchema.type_name)) valid = false
          if (ref.field === '합친개정') merged = target.result
          if (--remaining === 0) {
            if (!valid) { error = 'reference'; return }
            const transition = revisionTransitionIssue(document, parent ?? document, fields, merged)
            if (transition) { error = transition; return }
            const all = store.getAll()
            all.onsuccess = () => {
              const duplicate = (all.result as DocumentRecord[]).find(item => item.type === revisionType && item.pendingRevision
                && canonicalFields(item.fields) === canonicalFields(record.fields))
              if (duplicate) { saved = duplicate; return }
              const issue = cellEvidenceIssue(review, new Map((all.result as DocumentRecord[]).map(item => [item.id, item])))
                ?? tradeIssue({ id: document.id, type: document.type, fields: snapshot, review },
                new Map((all.result as DocumentRecord[]).map(item => [item.id, item])), document)
              if (issue) { error = issue; return }
              checkLocalInvoiceMoney(tx, { ...document, fields: snapshot, review }, all.result, issue => {
                if (issue) { error = issue; return }
                writeRecord(tx, record)
                saved = record
              })
            }
          }
        }
      }
    }
    return head
  }, accountId)
  if (!saved) throw new Error(error)
  return snapshotDocument(document, saved)
}

export async function saveCustomDefinition(definition: CustomDefinition, accountId?: string) {
  let problem = definitionError(definition, undefined, true)
  if (problem) throw new Error(problem)
  let saved: DocumentRecord | undefined
  await transaction('readwrite', tx => {
    const request = tx.objectStore(storeName).getAll()
    request.onsuccess = () => {
      const types = latestDefinitions(request.result)
      problem = definitionError(definition, key => types.find(item => item.definition.key === key)?.definition)
      if (problem) return
      if (types.some(item => item.definition.key !== definition.key
        && normalizedName(item.definition.name) === normalizedName(definition.name))) return
      const revision = (types.find(item => item.definition.key === definition.key)?.definition.revision ?? 0) + 1
      saved = customRecord(customDefinitionType, { 정의: { ...definition, revision } })
      writeRecord(tx, saved)
    }
    return request
  }, accountId)
  if (!saved) throw new Error(problem ?? 'duplicate')
  return saved
}

function customRecord(type: string, fields: Candidates): DocumentRecord {
  if (new TextEncoder().encode(JSON.stringify(fields)).length > 64 * 1024) throw new Error('size')
  const now = new Date().toISOString()
  return { id: crypto.randomUUID(), type, fields, createdAt: now, updatedAt: now }
}

export async function saveCustomDocument(definition: DocumentRecord, values: Candidates, accountId?: string) {
  const schema = readDefinition(definition.fields.정의)
  if (definition.type !== customDefinitionType || !schema || validate(schema.fields, values).length) throw new Error('Invalid document')
  const filtered = Object.fromEntries(schema.fields.filter(field => Object.hasOwn(values, field.name))
    .map(field => [field.name, values[field.name]]))
  const record = customRecord(customDocumentType, { 타입정의: `doc:${definition.id}`, 정의: schema, 값: filtered })
  let saved = false
  await transaction('readwrite', tx => {
    const request = tx.objectStore(storeName).getAll()
    request.onsuccess = () => {
      const targets = new Map((request.result as DocumentRecord[]).map(item => [item.id, item]))
      const target = targets.get(definition.id)
      if (target?.type !== customDefinitionType || canonicalFields(target.fields.정의) !== canonicalFields(schema)
        || documentRefs(record.type, record.fields).some(ref => !targets.has(ref.to) || ref.to === localSeedId)) return
      writeRecord(tx, record)
      saved = true
    }
    return request
  }, accountId)
  if (!saved) throw new Error('reference')
  return record
}

export async function cacheDocuments(accountId: string, records: DocumentRecord[], replace = false) {
  const changed: DocumentRecord[] = []
  await transaction('readwrite', tx => {
    const keys = tx.objectStore(storeName).getAllKeys()
    keys.onsuccess = () => {
      const existing = new Set(keys.result)
      const ordered = [...records].sort((a,b) => {
        if (a.type !== revisionType) return b.type === revisionType ? -1 : 0
        return b.type === revisionType ? compareRevisions(a, b) : 1
      })
      for (const record of ordered) {
        if (replace || !existing.has(record.id)) {
          writeRecord(tx, record, true)
          changed.push(record)
        }
      }
    }
    return keys
  }, accountId)
  return changed
}

export async function importCellArchive(text: string, accountId?: string) {
  const { ordered, failures } = prepareArchiveImport(text)
  const inserted: DocumentRecord[] = []
  const completed = new Set<string>()
  for (const { record, refs, row } of ordered) {
    const unresolved = refs.find(ref => !completed.has(ref.to))
    if (unresolved) {
      failures.push({ row, id: record.id, reason: 'dependency', details: `${unresolved.field} → ${unresolved.to}` })
      continue
    }
    const { fields } = record
    try {
      if (record.review && record.review.version !== await reviewVersion(record.type === revisionType
        ? revisionData(fields).값 : fields)) throw new Error('stale-confirmation')
      const result = await appendImportedDocument({ ...record, fields }, accountId)
      if (result.inserted) inserted.push(result.record)
      completed.add(record.id)
    } catch (error) {
      failures.push({ row, id: record.id, reason: 'save', details: error instanceof Error ? error.message : undefined })
    }
  }
  const stored = new Map((await listDocuments(accountId)).map(record => [record.id, record]))
  return { inserted, failures: failures.sort((a, b) => a.row - b.row),
    verified: !failures.length && ordered.every(item => sameArchiveRecord(stored.get(item.record.id), item.record)) }
}

function sameArchiveRecord(existing: DocumentRecord | undefined, record: DocumentRecord) {
  if (!existing) return false
  const { pendingRevision: _a, ...old } = existing
  const { pendingRevision: _b, ...next } = record
  return canonicalFields({ ...old, typeVersion: old.typeVersion ?? next.typeVersion }) === canonicalFields(next)
}

async function appendImportedDocument(record: DocumentRecord, accountId?: string) {
  if (record.type === revisionType && accountId) record = { ...record, pendingRevision: 1 }
  const saved = record
  let inserted = true
  let conflict = false
  await transaction('readwrite', tx => {
    const store = tx.objectStore(storeName)
    const lookup = store.get(record.id)
    lookup.onsuccess = () => {
      const sample = record.id === localSeedId && record.type === projectSchema.type_name && lookup.result
        && canonicalFields(lookup.result.fields) === canonicalFields(record.fields)
      if (lookup.result === undefined || sample && !sameArchiveRecord(lookup.result, record)) writeRecord(tx, saved, !!sample)
      else if (sameArchiveRecord(lookup.result, record)) inserted = false
      else conflict = true
    }
    return lookup
  }, accountId)
  if (conflict) throw new Error('Same document ID, different content')
  return { record: saved, inserted }
}


export async function deviceTransferKey(scope?: string): Promise<TransferKey> {
  const existing = await transaction('readonly', tx => tx.objectStore(exchangeName).get('key'), scope)
  if (existing) return existing
  const candidate = await generateTransferKey()
  let selected = candidate
  await transaction('readwrite', tx => {
    const store = tx.objectStore(exchangeName)
    const request = store.get('key')
    request.onsuccess = () => {
      if (request.result) selected = request.result
      else store.add(candidate, 'key')
    }
    return request
  }, scope)
  return selected
}

export function guestExchangeStore(scope?: string): ExchangeStore {
  return {
    async read() {
      return await transaction('readonly', tx => tx.objectStore(exchangeName).get('state'), scope)
        ?? { version: 'empty', state: emptyExchange() }
    },
    async readDocument(id, revision) {
      if (revision === undefined) return getDocument(id, scope)
      const root = await transaction('readonly', tx => tx.objectStore(storeName).get(id), scope)
      if (!root || root.type === revisionType) return
      if (revision === 'base') return root
      const pinned = await transaction('readonly', tx => tx.objectStore(storeName).get(revision), scope)
      if (pinned?.type === revisionType && revisionData(pinned.fields).원본 === 'doc:' + id) {
        return snapshotDocument(root, pinned)
      }
    },
    async commit(version: string, state: ExchangeState, document?: DocumentRecord) {
      let committed = false
      let issue: string | undefined
      await transaction('readwrite', tx => {
        const store = tx.objectStore(exchangeName)
        const read = store.get('state')
        read.onsuccess = () => {
          if ((read.result?.version ?? 'empty') !== version) return
          const save = () => {
            if (document) writeRecord(tx, document)
            store.put({ version: crypto.randomUUID(), state }, 'state')
            committed = true
          }
          if (!document) { save(); return }
          const documents = tx.objectStore(storeName).getAll()
          documents.onsuccess = () => {
            const targets = new Map<string, DocumentRecord>(documents.result.map(item => [item.id, item]))
            issue = cellEvidenceIssue(document.review, targets) ?? tradeIssue(document, targets)
            if (!issue) checkLocalInvoiceMoney(tx, document, documents.result, moneyIssue => {
              issue = moneyIssue
              if (!issue) save()
            })
          }
        }
        return read
      }, scope)
      if (issue) throw new Error(issue)
      return committed
    },
  }
}


function checkLocalInvoiceMoney(tx: IDBTransaction, document: DocumentRecord, records: DocumentRecord[],
  decide: (issue?: string) => void) {
  if (!tradeType(document.type)) { decide(); return }
  const payments = tx.objectStore(paymentsName).getAll()
  payments.onsuccess = () => decide(invoiceMoneyIssue(document, records, payments.result))
}

export async function readLocalPayments(invoice: string, scope?: string) {
  let records: DocumentRecord[] = []
  const entries: Payment[] = await transaction('readonly', tx => {
    const result = tx.objectStore(storeName).getAll()
    result.onsuccess = () => { records = result.result }
    return tx.objectStore(paymentsName).getAll()
  }, scope)
  const payments = entries.filter(item => item.invoice === invoice)
  return { payments, summary: invoiceBalance(invoiceHeads(records).get(invoice), payments) }
}

export async function saveLocalPayment(input: Payment, scope?: string) {
  const payment = parsePayment(input)
  let issue: string | undefined
  await transaction('readwrite', tx => {
    const records = tx.objectStore(storeName).getAll()
    records.onsuccess = () => {
      const store = tx.objectStore(paymentsName)
      const payments = store.getAll()
      payments.onsuccess = () => {
        const previous = (payments.result as Payment[]).find(item => item.id === payment.id)
        if (previous) {
          if (stable(previous) !== stable(payment)) issue = 'payment-id-conflict'
          return
        }
        issue = paymentIssue(invoiceHeads(records.result).get(payment.invoice), payments.result, payment)
        if (!issue) store.add(payment)
      }
    }
    return records
  }, scope)
  if (issue) throw new Error(issue)
  return readLocalPayments(payment.invoice, scope)
}
