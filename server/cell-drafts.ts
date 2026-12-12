import { lookupInvoiceSchema } from '../src/core/builtin-types'
import { codecCandidate, codecConfirmation, codecDraftReview, type CodecDraftReview } from '../src/core/codec-review'
import type { validateCodecSubmission } from '../src/core/codec-submission'
import { canonicalFields } from '../src/core/sync-documents'
import {
  buildReview, confirmedTrade, draftReviewFields, mergeEvidence, prepareReview, reviewVersion, taxIssue, tradeValues, validAmountReentry, validBook, validConversion,
  type Candidate, type Conversion,
} from '../src/core/trade-review'
import type { Candidates } from '../src/core/validator'
import { revisionData, revisionType } from '../src/core/revision'
import { cellHasInvoiceLookups, decode, fieldIssues, findDocument, insertDocument, isRecord, referenceIssues, revisionHeadGuard } from './cell-documents'
import { pluginWriteGuard, type PluginScope } from './cell-plugins'
import { type CellDatabase } from './cell-storage'

type Submitter = { tokenId: string; name: string }
export type CellDraft = { id: string; type: string; fields: Candidates; source: string; created_at: string
  candidate: Candidate; version: string; tokenId?: string; codec?: CodecDraftReview }
export type ImportFailure = { id: string; file: string; hash: string; converter: string; version: string
  stage: string; reason: string; firstFailure?: string; at: string; codec?: CodecDraftReview }
type Attempt = { id: string; token_id: string; payload: string; first_failure: string | null; failed: number }
const object = (value: unknown) => isRecord(value) ? value : {}
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const hashPattern = /^[a-f0-9]{64}$/i

async function findAttempt(cell: CellDatabase, id: string) {
  const [row] = await cell.rows(`SELECT * FROM ${cell.table('import_attempts')} WHERE id = ?`, [id])
  return row as Attempt | undefined
}

async function failureRoot(cell: CellDatabase, id: string | undefined, submitter: Submitter, file: string) {
  if (!id) return null
  const row = await findAttempt(cell, id)
  if (!row || !row.failed || row.token_id !== submitter.tokenId || JSON.parse(row.payload).file !== file) {
    throw new Error('Invalid first failure')
  }
  return row.first_failure || row.id
}

export async function recordImportFailure(cell: CellDatabase, value: unknown, submitter: Submitter, scope?: PluginScope) {
  const { id, file, hash, converter, version, stage, reason, firstFailure } = object(value)
  if (typeof id !== 'string' || !idPattern.test(id) || typeof hash !== 'string' || !hashPattern.test(hash)
    || ![file, converter, version, stage, reason].every(entry => typeof entry === 'string' && entry.trim() && entry.length <= 2048)
    || firstFailure !== undefined && typeof firstFailure !== 'string') throw new Error('Invalid import failure')
  const root = await failureRoot(cell, firstFailure, submitter, String(file))
  const data = { id, file, hash, converter, version, stage, reason, firstFailure: root ?? undefined }
  const encoded = canonicalFields(data)
  const guard = pluginWriteGuard(cell, scope)
  const [inserted] = await cell.batch([{
    sql: `INSERT INTO ${cell.table('import_attempts')} (id, token_id, payload, first_failure, failed)
      SELECT ?, ?, ?, ?, 1 WHERE ${guard.sql} ON CONFLICT(id) DO NOTHING RETURNING id`,
    params: [id, submitter.tokenId, canonicalFields({ ...data, at: new Date().toISOString() }), root ?? '', ...guard.params],
  }])
  if (!inserted.results?.length) {
    if (scope && !(await cell.rows(`SELECT 1 WHERE ${guard.sql}`, guard.params)).length) throw new Error('Registration inactive')
    const prior = await findAttempt(cell, id)
    if (!prior || prior.token_id !== submitter.tokenId || !prior.failed
      || canonicalFields({ ...JSON.parse(prior.payload), at: undefined }) !== encoded) throw new Error('Attempt ID conflict')
  }
  return id
}


type CheckedSubmission = Extract<ReturnType<typeof validateCodecSubmission>, { valid: true }>

export async function submitCodecDraft(cell: CellDatabase, checked: CheckedSubmission, scope: PluginScope,
  replace?: { id: string; version: string }) {
  const { result, selection, reportVersion } = checked
  if (selection.operation !== 'create' || result.outcome === 'artifact') throw new Error('result-outside-registration')
  const at = new Date().toISOString()
  const id = replace?.id ?? 'codec-' + result.attemptId.slice(3)
  const history = result.provenance.attempt
  const parent = history.kind === 'retry' ? await findAttempt(cell, history.firstFailure) : undefined
  if (history.kind === 'retry' && (!parent?.failed || parent.token_id !== scope.tokenId || !parent.id.startsWith('v2:'))) {
    throw new Error('invalid-first-failure')
  }
  const firstFailure = parent?.first_failure || parent?.id
  const codec = await codecDraftReview(result.lossReport)
  const type = selection.target.typeName
  const guard = pluginWriteGuard(cell, scope)
  const attempts = cell.table('import_attempts')
  const drafts = cell.table('drafts')
  const attemptContent = canonicalFields({ result, selection, reportVersion, replace })
  const failure = result.outcome === 'failure'
  if (replace && failure) throw new Error('result-outside-registration')
  const prior = async () => {
    const saved = await findAttempt(cell, result.attemptId)
    if (!saved) return false
    if (saved.token_id !== scope.tokenId || JSON.parse(saved.payload).attemptContent !== attemptContent) throw new Error('attempt-conflict')
    return true
  }
  const source = scope.registration.manifest.name
  const file = result.provenance.observations.find(observation => observation.kind === 'file')
  const payload = canonicalFields({ id: result.attemptId, attemptContent, codec, firstFailure, at,
    ...(failure ? { converter: result.codecId, version: result.version, file: file?.kind === 'file' ? file.sourceId : undefined, hash: file?.kind === 'file' ? file.sha256 : undefined, ...result.failure } : {}) })
  const accepted = { attemptId: result.attemptId, ...(failure ? {} : { draftId: id }) }
  if (!(await cell.rows(`SELECT 1 WHERE ${guard.sql}`, guard.params)).length) throw new Error('registration-inactive')
  if (await prior()) return accepted
  const writes = []
  let encoded = ''
  if (result.outcome === 'proposal' && result.proposal.kind === 'create') {
    const { fields } = result.proposal
    const issues = fieldIssues(type, fields)
    if (issues.length || (await referenceIssues(cell, type, fields)).length) throw new Error('invalid-candidate-fields-or-reference')
    const candidate = codecCandidate(result, at)
    if (!candidate) throw new Error('invalid-codec-observations')
    encoded = canonicalFields({ fields, candidate, tokenId: scope.tokenId, codec })
    if (replace) {
      const [row] = await cell.rows(`SELECT * FROM ${drafts} WHERE id=?`, [id])
      const previous = row && await parseDraft(row)
      if (!previous?.codec || previous.tokenId !== scope.tokenId || previous.version !== replace.version) {
        throw new Error('stale-codec-draft')
      }
      writes.push({
        sql: `UPDATE ${drafts} SET fields=? WHERE id=? AND fields=? AND ${guard.sql}
          AND NOT EXISTS (SELECT 1 FROM ${attempts} WHERE id=?)`,
        params: [encoded, id, String(row.fields), ...guard.params, result.attemptId],
      })
    } else writes.push({
      sql: `INSERT INTO ${drafts} (id,type,fields,source,created_at)
        SELECT ?,?,?,?,? WHERE ${guard.sql} AND NOT EXISTS (SELECT 1 FROM ${attempts} WHERE id=?)
        AND NOT EXISTS (SELECT 1 FROM ${cell.table('documents')} WHERE id=?) ON CONFLICT(id) DO NOTHING`,
      params: [id, type, encoded, source, at, ...guard.params, result.attemptId, id],
    })
  } else if (!failure) throw new Error('result-outside-registration')
  const [saved] = (await cell.batch([...writes, {
    sql: `INSERT INTO ${attempts} (id,token_id,payload,first_failure,failed)
      SELECT ?,?,?,?,? WHERE ${guard.sql}${failure ? '' : ` AND EXISTS (SELECT 1 FROM ${drafts} WHERE id=? AND fields=?)`}
      ON CONFLICT(id) DO NOTHING RETURNING id`,
    params: [result.attemptId, scope.tokenId, payload, firstFailure ?? '', failure ? '1' : '0', ...guard.params,
      ...failure ? [] : [id, encoded]],
  }])).slice(-1)
  if (!saved.results?.length) {
    if (!(await cell.rows(`SELECT 1 WHERE ${guard.sql}`, guard.params)).length) throw new Error('registration-inactive')
    if (!await prior()) throw new Error(replace ? 'stale-codec-draft' : 'draft-conflict')
  }
  return accepted
}

export async function listImportFailures(cell: CellDatabase): Promise<ImportFailure[]> {
  const rows = await cell.rows(`SELECT payload FROM ${cell.table('import_attempts')} WHERE failed = 1 ORDER BY id`)
  return rows.map(row => JSON.parse(String(row.payload)))
}

export function parseCandidate(value: unknown, type: string, fields: Candidates, plugin: boolean): Candidate | undefined {
  if (value === undefined && !plugin) return { evidence: {} }
  const input = object(value)
  const { evidence, conversion } = input
  if (Object.keys(input).some(key => key !== 'evidence' && key !== 'conversion') || !validBook(evidence) || plugin !== (conversion !== undefined)) return
  if (!plugin) return { evidence }
  const values = tradeValues(type, fields)
  if (!Object.keys(values).length || !validConversion(conversion, values) || !idPattern.test(conversion.attempt)) return
  for (const [key, field] of Object.entries(values)) {
    if (field === null) continue
    const place = conversion.locations[key]
    if (!evidence[key]?.some(item => item.source.kind === 'file' && item.source.original === conversion.file
      && item.source.version === conversion.hash && item.source.position === place.sheet + '!' + place.cells
      && canonicalFields(item.value) === canonicalFields(field))) return
  }
  return { evidence, conversion }
}

export async function proposeDraft(cell: CellDatabase, type: string, fields: Candidates, submitter: Submitter,
  candidate: Candidate = { evidence: {} }, id = candidate.conversion?.attempt ?? crypto.randomUUID(), scope?: PluginScope) {
  const readOnly = fieldIssues(type, fields).find(issue => issue.code === 'read-only')
  if (readOnly) throw new Error(`${readOnly.field}: ${readOnly.message}`)
  if (!idPattern.test(id)) throw new Error('Invalid proposal ID')
  const conversion = candidate.conversion
  const at = new Date().toISOString()
  const root = await failureRoot(cell, conversion?.firstFailure, submitter, conversion?.file ?? '')
  const normalized = conversion ? { ...candidate, conversion: { ...conversion, firstFailure: root ?? undefined } } : candidate
  const encoded = canonicalFields({ fields, candidate: normalized, tokenId: submitter.tokenId })
  const payload = canonicalFields({ type, encoded })
  const attempts = cell.table('import_attempts')
  const guard = pluginWriteGuard(cell, scope)
  const [, selected] = await cell.batch([{
    sql: `INSERT INTO ${cell.table('drafts')} (id, type, fields, source, created_at)
      SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM ${attempts} WHERE id = ?)
      AND NOT EXISTS (SELECT 1 FROM ${cell.table('documents')} WHERE id = ?) AND ${guard.sql}
      ON CONFLICT(id) DO NOTHING`,
    params: [id, type, encoded, submitter.name, at, id, id, ...guard.params],
  }, {
    sql: `INSERT INTO ${attempts} (id, token_id, payload, first_failure, failed)
      SELECT ?, ?, ?, ?, 0 FROM ${cell.table('drafts')} WHERE id = ? AND fields = ? AND ${guard.sql}
      ON CONFLICT(id) DO NOTHING RETURNING id`,
    params: [id, submitter.tokenId, payload, root ?? '', id, encoded, ...guard.params],
  }])
  if (!selected.results?.length) {
    if (scope && !(await cell.rows(`SELECT 1 WHERE ${guard.sql}`, guard.params)).length) throw new Error('Registration inactive')
    const prior = await findAttempt(cell, id)
    if (!prior || prior.failed || prior.payload !== payload || prior.token_id !== submitter.tokenId) throw new Error('Proposal ID conflict')
  }
  return id
}

export async function listDrafts(cell: CellDatabase) {
  const [result] = await cell.batch([
    { sql: `SELECT * FROM ${cell.table('drafts')} ORDER BY created_at DESC, id DESC` },
  ])
  return Promise.all((result.results ?? []).map(parseDraft))
}

async function parseDraft(row: Record<string, unknown>): Promise<CellDraft> {
  const parsed = JSON.parse(String(row.fields))
  return {
    id: String(row.id), type: String(row.type), fields: parsed.fields ?? parsed,
    source: String(row.source), created_at: String(row.created_at),
    candidate: parsed.candidate ?? { evidence: {} }, tokenId: parsed.tokenId,
    ...(parsed.codec ? { codec: parsed.codec } : {}),
    version: await reviewVersion([row.type, parsed]),
  }
}

export async function discardDraft(cell: CellDatabase, id: string) {
  const [deleted] = await cell.batch([
    { sql: `DELETE FROM ${cell.table('drafts')} WHERE id = ?`, params: [id] },
  ])
  return !!deleted.meta?.changes
}

export async function confirmDraft(cell: CellDatabase, id: string, actor: string, version: string,
  selected: string[], individual: string[], additional?: unknown, reentered: unknown = {}) {
  if (!validAmountReentry(reentered)) return { outcome: 'invalid' as const, reason: 'invalid-amount-reentry' }
  const [result] = await cell.batch([
    { sql: `SELECT * FROM ${cell.table('drafts')} WHERE id = ?`, params: [id] },
  ])
  const row = result.results?.[0]
  const request = await reviewVersion([[...new Set(selected)].sort(), [...new Set(individual)].sort(), additional ?? {},
    ...(Object.keys(reentered).length ? [reentered] : [])])
  if (!row) {
    const existing = await findDocument(cell, id)
    if (existing?.review?.draftApproval?.version === version && existing.review.draftApproval.actor === actor
      && existing.review.draftApproval.request === request) {
      return { outcome: 'confirmed' as const, document: existing }
    }
    return { outcome: 'missing' as const }
  }
  const draft = await parseDraft(row)
  if (draft.version !== version) return { outcome: 'invalid' as const, reason: 'stale-confirmation' }
  if (additional !== undefined && !validBook(additional)) return { outcome: 'invalid' as const, reason: 'invalid-evidence' }
  const evidence = mergeEvidence(draft.candidate.evidence, additional ?? {})
  const fields = draft.codec ? draft.fields : draftReviewFields(draft.type, draft.fields, draft.candidate)
  const taxProblem = taxIssue(draft.type, fields)
  if (taxProblem) return { outcome: 'invalid' as const, reason: taxProblem,
    ...(draft.codec ? {} : { issues: [{ field: '소비세', code: taxProblem }] }) }
  const at = new Date().toISOString()
  const { review, issues } = prepareReview(draft.type, fields, { ...draft.candidate, evidence },
    selected, individual, actor, at, await reviewVersion(fields), undefined, reentered)
  if (draft.codec) {
    const decision = codecConfirmation(draft.codec, draft.type, fields, evidence, selected)
    if ('reason' in decision) return { outcome: 'invalid' as const, reason: decision.reason }
    review.codecApproval = decision.approval
  }
  if (issues.length) return { outcome: 'invalid' as const, reason: 'unconfirmed-fields', ...(draft.codec ? {} : { issues }) }
  review.draftApproval = { version, request, actor, at }
  if (draft.tokenId) review.submitted = { tokenId: draft.tokenId, name: draft.source }
  const document = decode({
    id, type: draft.type, fields,
    typeVersion: draft.type === lookupInvoiceSchema.type_name && await cellHasInvoiceLookups(cell)
      ? lookupInvoiceSchema.type_version : undefined,
    created_at: draft.created_at, updated_at: at, review,
  })
  if (typeof document === 'string') return { outcome: 'invalid' as const, reason: document }
  const inserted = await insertDocument(cell, document, String(row.fields))
  if (inserted.status === 'inserted') return { outcome: 'confirmed' as const, document }
  if (draft.codec) {
    const [current] = await cell.rows(`SELECT fields FROM ${cell.table('drafts')} WHERE id=?`, [id])
    if (current && current.fields !== row.fields) return { outcome: 'invalid' as const, reason: 'stale-confirmation' }
  }
  return { outcome: 'invalid' as const, reason: inserted.reason ?? 'Draft is no longer pending' }
}

export async function confirmCodecRevision(cell: CellDatabase, actor: string, input: unknown) {
  const { documentId, baseRevision, reportId, snapshot, reason, evidence = {}, selected = [], individual = [] } = object(input)
  const invalid = (reason: string) => ({ outcome: 'invalid' as const, reason })
  if (typeof documentId !== 'string' || typeof baseRevision !== 'string' || typeof reportId !== 'string' || !isRecord(snapshot)
    || !validBook(evidence) || !Array.isArray(selected) || !Array.isArray(individual)
    || [...selected, ...individual].some(key => typeof key !== 'string') || reason !== undefined && typeof reason !== 'string') {
    return invalid('invalid-codec-revision')
  }
  const head = revisionHeadGuard(cell, documentId)
  const [current] = await cell.rows(`SELECT ${head.sql} AS id`, head.params)
  if (current?.id !== baseRevision) return invalid('stale-base-revision')
  const [root, parent] = await Promise.all([findDocument(cell, documentId), findDocument(cell, baseRevision)])
  if (!root || !parent) return invalid('stale-base-revision')
  const prior = parent.review?.codecApproval
  if (!prior || prior.reportId !== reportId) return invalid('stale-confirmation')
  const attempt = await findAttempt(cell, prior.attemptId)
  const codec: CodecDraftReview | undefined = attempt ? JSON.parse(attempt.payload).codec : undefined
  if (!codec || codec.reportId !== reportId) return invalid('stale-confirmation')
  const taxProblem = taxIssue(root.type, snapshot)
  if (taxProblem) return invalid(taxProblem)
  const at = new Date().toISOString()
  const book = Object.fromEntries(Object.entries(parent.review?.fields ?? {}).map(([key, claim]) => [key, claim.evidence]))
  for (const [key, claims] of Object.entries(evidence)) {
    Object.defineProperty(book, key, { value: [...(Object.hasOwn(book, key) ? book[key] : []), ...claims], enumerable: true })
  }
  const values = tradeValues(root.type, snapshot)
  const reviewed = [...new Set([...selected, ...Object.keys(parent.review?.fields ?? {}).filter(field =>
    canonicalFields(parent.review?.fields[field]?.value) === canonicalFields(values[field]))])]
  const decision = codecConfirmation(codec, root.type, snapshot, book, reviewed, baseRevision)
  if ('reason' in decision && decision.reason) return invalid(decision.reason)
  const patch = buildReview(root.type, snapshot, { evidence }, selected, individual,
    actor, at, await reviewVersion(snapshot), parent.review)
  patch.codecApproval = decision.approval
  patch.draftApproval = { actor, at, version: await reviewVersion([snapshot, reportId, baseRevision]),
    request: await reviewVersion([selected, individual, evidence]) }
  if (!confirmedTrade(root.type, snapshot, patch)) return invalid('unconfirmed-fields')
  const revision = decode({ id: crypto.randomUUID(), type: revisionType, created_at: at, updated_at: at, review: patch,
    fields: { 원본: 'doc:' + documentId, 이전: 'doc:' + baseRevision, 작성자: actor, 타입: root.type,
      차수: (parent.type === revisionType ? revisionData(parent.fields).차수 : 1) + 1, 값: snapshot, ...(reason ? { 사유: reason } : {}) } })
  if (typeof revision === 'string') return invalid(revision)
  const saved = await insertDocument(cell, revision, undefined, false, undefined, { rootId: documentId, id: baseRevision })
  return saved.status === 'inserted' ? { outcome: 'confirmed' as const, document: revision } : invalid(saved.reason ?? 'stale-base-revision')
}
