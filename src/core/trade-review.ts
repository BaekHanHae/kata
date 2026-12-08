import type { CodecApproval } from './codec-review'
import type { Candidates, EstimateItem } from './validator'
import { addYen, itemSubtotal, standardConsumptionTax, type YenAmount } from './yen'

export type Actor = { kind: 'person' | 'agent' | 'plugin'; id: string }
type Observation = { id: string; controller: string; path: string }
type Root = Observation & { original?: string; fingerprint?: string }
export type Source = {
  kind: 'file' | 'cell' | 'calculation' | 'person'
  original: string
  version: string
  position: string
  observedAt: string
  recordedAt: string
  actor: Actor
  observation?: Observation
  parents?: string[]
  inputs?: string[]
}
export type Evidence = { id: string; value: unknown; source: Source }
export type EvidenceBook = Record<string, Evidence[]>
export type Conversion = {
  attempt: string; file: string; hash: string; converter: string; version: string
  locations: Record<string, { sheet: string; cells: string }>
  firstFailure?: string
}
export type Review = {
  version: string
  approved: { actor: string; at: string }
  fields: Record<string, { value: unknown; evidence: Evidence[]; by: string; at: string }>
  draftApproval?: { version: string; request: string; actor: string; at: string }
  submitted?: { tokenId: string; name: string }
  conversion?: Conversion
  codecApproval?: CodecApproval
}
export type Candidate = { evidence: EvidenceBook; conversion?: Conversion }
export type ReviewIssue = { field: string; code: string }
export type AmountReentry = Partial<Record<'소계' | '합계', string>>
export type TradeRecord = { id: string; type: string; fields: Candidates; review?: Review; revisionId?: string }

export const tradeType = (type: string) => type === '견적서' || type === '청구서'
const money = new Set(['소계', '합계'])
const reentryPosition = (field: string) => field + ':reentry'
const has = (obj: object, key: string) => Object.hasOwn(obj, key)
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 2048
const keys = (value: object, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key))
const scalar = (value: unknown) => text(value) || typeof value === 'number' && Number.isFinite(value)
const timestamp = (value: unknown): value is string => text(value) && Number.isFinite(Date.parse(value))

export function stable(value: unknown): string {
  return JSON.stringify(value, (_, part: unknown) => record(part)
    ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : part)
}

export async function reviewVersion(value: unknown) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable(value)))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function tradeValues(type: string, fields: Candidates): Candidates {
  if (!tradeType(type)) return {}
  const tax = Number.isSafeInteger(fields.소비세) && Number(fields.소비세) >= 0 ? fields.소비세 : null
  const values: Candidates = { 거래처: fields.거래처 ?? null, 소비세: tax }
  const items = fields.항목 as EstimateItem[] | undefined
  if (Array.isArray(items) && items.every(item => item && Number.isSafeInteger(item.단가)
    && typeof item.수량 === 'number' && Number.isFinite(item.수량))) {
    for (const [index, item] of items.entries()) {
      values[`항목.${index}.품목`] = item.품목
      values[`항목.${index}.수량`] = item.수량
      values[`항목.${index}.단가`] = item.단가
    }
    const subtotal = items.reduce<YenAmount>((sum, item) => addYen(sum, itemSubtotal(item.단가, item.수량)), 0n)
    values.소계 = String(subtotal)
    values.합계 = tax !== null ? String(addYen(subtotal, BigInt(tax as number))) : null
  }
  if (type === '청구서') values.근거견적 = fields.근거견적 ?? null
  return values
}

export function calculatedTax(type: string, fields: Candidates) {
  const subtotal = tradeValues(type, fields).소계
  return typeof subtotal === 'string' ? standardConsumptionTax(subtotal) : undefined
}

export function taxIssue(type: string, fields: Candidates) {
  if (!tradeType(type)) return
  const calculated = calculatedTax(type, fields)
  if (calculated === undefined) return 'tax-calculation'
  if (fields.소비세 !== calculated) return 'tax-source-mismatch'
}

export function draftReviewFields(type: string, fields: Candidates, candidate: Candidate): Candidates {
  if (!tradeType(type) || candidate.conversion || fields.소비세 != null) return fields
  return { ...fields, 소비세: calculatedTax(type, fields) }
}

export function validEvidence(value: unknown): value is Evidence {
  if (!record(value) || !keys(value, ['id', 'value', 'source']) || !text(value.id)
    || !scalar(value.value) || !record(value.source)) return false
  const s = value.source
  return keys(s, ['kind', 'original', 'version', 'position', 'observedAt', 'recordedAt', 'actor', 'observation', 'parents', 'inputs'])
    && ['file', 'cell', 'calculation', 'person'].includes(String(s.kind))
    && text(s.original) && text(s.version) && text(s.position) && timestamp(s.observedAt)
    && timestamp(s.recordedAt) && record(s.actor) && ['person', 'agent', 'plugin'].includes(String(s.actor.kind))
    && keys(s.actor, ['kind', 'id']) && text(s.actor.id)
    && (s.kind !== 'file' || /^[a-f0-9]{64}$/i.test(s.version))
    && (s.kind !== 'calculation' || Array.isArray(s.inputs) && s.inputs.length > 0 && s.inputs.every(text))
    && (s.parents === undefined || Array.isArray(s.parents) && s.parents.every(text))
    && (s.observation === undefined || record(s.observation) && keys(s.observation, ['id', 'controller', 'path']) && text(s.observation.id)
      && text(s.observation.controller) && text(s.observation.path))
}

export function validBook(value: unknown): value is EvidenceBook {
  return record(value) && Object.values(value).every(list => Array.isArray(list) && list.length <= 16 && list.every(validEvidence))
}

export function validAmountReentry(value: unknown): value is AmountReentry {
  return record(value) && Object.entries(value).every(([field, amount]) =>
    money.has(field) && typeof amount === 'string' && amount.length <= 64)
}

function calculationInputs(values: Candidates, field: string) {
  if (field === '합계') return ['소계', '소비세']
  if (field === '소비세') return ['소계']
  return Object.keys(values).filter(key => /^항목\.\d+\.(수량|단가)$/.test(key))
}

export function provenance(values: Candidates, book: EvidenceBook, requireIndependent?: ReadonlySet<string>) {
  const index = new Map<string, Evidence>()
  const duplicate = new Set<string>()
  for (const list of Object.values(book)) for (const item of list) {
    if (index.has(item.id)) duplicate.add(item.id)
    index.set(item.id, item)
  }
  function roots(item: Evidence, seen: Set<string>): { observations: Root[]; issue?: string } {
    if (seen.size >= 32) return { observations: [], issue: 'lineage-depth' }
    if (seen.has(item.id)) return { observations: [], issue: 'cyclic-lineage' }
    if (duplicate.has(item.id)) return { observations: [], issue: 'duplicate-evidence' }
    if (!item.source.parents?.length) return item.source.observation
      ? { observations: [{ ...item.source.observation, ...(item.source.kind === 'file'
        ? { original: item.source.original, fingerprint: item.source.version.toLowerCase() } : {}) }] } : { observations: [], issue: 'unknown-lineage' }
    const ancestors = item.source.parents.map(id => {
      const parent = index.get(id)
      return parent ? roots(parent, new Set([...seen, item.id])) : { observations: [], issue: 'unknown-lineage' }
    })
    return { observations: ancestors.flatMap(entry => entry.observations), issue: ancestors.find(entry => entry.issue)?.issue }
  }
  const independent = (a: Root[], b: Root[]) => a.length > 0 && b.length > 0
    && a.every(x => b.every(y => x.id !== y.id && x.controller !== y.controller && x.path !== y.path
      && (!x.original || !y.original || x.original !== y.original)
      && (!x.fingerprint || !y.fingerprint || x.fingerprint !== y.fingerprint)))
  const rows = Object.entries(values).map(([field, value]) => {
    const evidence = has(book, field) ? book[field] : []
    const claims = evidence.filter(item => item.source.kind !== 'calculation')
      .map(item => ({ item, ...roots(item, new Set()) }))
    const lineage = claims.find(entry => entry.issue)?.issue
    const conflicts = claims.some((a, i) => claims.slice(i + 1).some(b =>
      independent(a.observations, b.observations) && stable(a.item.value) !== stable(b.item.value)))
    const matching = claims.filter(entry => stable(entry.item.value) === stable(value))
    const pair = matching.some((a, i) => matching.slice(i + 1).some(b => independent(a.observations, b.observations)))
    const issue = value === null || !evidence.length ? 'unknown-source'
      : lineage ?? (conflicts ? 'conflicting-values'
        : (money.has(field) || requireIndependent?.has(field)) && !pair ? 'independent-sources-required'
        : !evidence.some(item => stable(item.value) === stable(value)) ? 'value-mismatch' : undefined)
    return { field, value, evidence, claims, issue }
  })
  const items = rows.filter(({ field }) => /^항목\.\d+\.(품목|수량|단가)$/.test(field))
  for (const row of rows) {
    if (!money.has(row.field) || requireIndependent?.has(row.field) || row.issue !== 'independent-sources-required') continue
    const calculation = row.evidence.find(({ id, value, source }) => source.kind === 'calculation'
      && source.original === 'kata-jpy-items' && source.version === '1' && source.position === row.field
      && !duplicate.has(id) && stable(value) === stable(row.value)
      && stable(source.inputs) === stable(calculationInputs(values, row.field)))
    const reentry = row.claims.find(({ item: { source } }) => source.kind === 'person' && source.actor.kind === 'person'
      && source.position === reentryPosition(row.field) && !source.parents?.length)
    if (!calculation || !reentry) continue
    if (row.claims.some(({ item }) => stable(item.value) !== stable(row.value))) {
      row.issue = 'conflicting-values'
    } else if (items.length > 0 && items.every(({ issue }) => !issue)
      && (row.field === '소계' || rows.some(({ field, issue }) => field === '소비세' && !issue))) {
      row.issue = undefined
    }
  }
  return rows
}

export function humanEvidence(values: Candidates, fields: string[], actor: string, at: string): EvidenceBook {
  return Object.fromEntries(fields.filter(field => has(values, field) && values[field] !== null).map(field => [field, [{
    id: crypto.randomUUID(), value: values[field], source: {
      kind: 'person', original: actor, version: at, position: field, observedAt: at, recordedAt: at,
      actor: { kind: 'person', id: actor }, observation: { id: actor, controller: actor, path: 'person:' + actor },
    },
  }]]))
}

export function mergeEvidence(base: EvidenceBook, additional: EvidenceBook): EvidenceBook {
  return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(additional)])].map(field =>
    [field, [...(has(base, field) ? base[field] : []), ...(has(additional, field) ? additional[field] : [])]]))
}

export function prepareReview(type: string, fields: Candidates, candidate: Candidate, selected: string[],
  individual: string[], actor: string, at: string, version: string, previous?: Review, reentered: AmountReentry = {}) {
  const values = tradeValues(type, fields)
  const entries = Object.fromEntries(Object.entries(previous?.fields ?? {}).filter(([field, old]) =>
    has(values, field) && stable(values[field]) === stable(old.value)))
  const reviewed = new Set(selected)
  const book: EvidenceBook = Object.fromEntries(Object.entries(entries).map(([field, item]) => [field, item.evidence]))
  for (const [field, evidence] of Object.entries(candidate.evidence)) {
    Object.defineProperty(book, field, { enumerable: true, configurable: true, writable: true,
      value: evidence.map(item => money.has(field) && item.source.position === reentryPosition(field)
        ? { ...item, source: { ...item.source, position: field } } : item) })
  }
  const additions = humanEvidence(values, individual.filter(field => reviewed.has(field)
    && (money.has(field) || !candidate.evidence[field]?.length)), actor, at)
  const issues: ReviewIssue[] = []
  for (const [field, evidence] of Object.entries(additions)) {
    const entered = reentered[field as keyof AmountReentry]?.trim()
    if (money.has(field) && entered) {
      if (!/^-?\d+(?:\.\d+)?$/.test(entered) || entered.length > 64) {
        issues.push({ field, code: 'invalid-amount-reentry' })
      } else {
        evidence[0].value = String(addYen(0n, entered))
        evidence[0].source.position = reentryPosition(field)
        if (stable(evidence[0].value) !== stable(values[field])) issues.push({ field, code: 'conflicting-values' })
      }
    }
    book[field] = money.has(field) ? [...(book[field] ?? []), ...evidence] : evidence
  }
  for (const field of ['소계', '합계', '소비세']) {
    if (!reviewed.has(field) || values[field] === null || !has(values, field)) continue
    if (field === '소비세' && (candidate.evidence[field]?.length || values[field] !== calculatedTax(type, fields))) continue
    book[field] = [...(book[field] ?? []).filter(item => item.source.kind !== 'calculation'), {
      id: crypto.randomUUID(), value: values[field], source: {
        kind: 'calculation', original: field === '소비세' ? 'kata-jpy-standard-tax' : 'kata-jpy-items', version: '1', position: field,
        inputs: calculationInputs(values, field),
        observedAt: at, recordedAt: at, actor: { kind: 'person', id: actor },
      },
    }]
  }
  for (const item of provenance(values, book)) {
    if (issues.some(({ field }) => field === item.field)) continue
    if (reviewed.has(item.field) && !item.issue) {
      entries[item.field] = { value: item.value, evidence: item.evidence, by: actor, at }
    } else if (reviewed.has(item.field) && item.issue) {
      issues.push({ field: item.field, code: item.issue })
    } else if (!has(entries, item.field)) {
      issues.push({ field: item.field, code: item.issue ?? 'confirmation-required' })
    }
  }
  const review: Review = { version, approved: { actor, at }, fields: entries,
    conversion: candidate.conversion ?? previous?.conversion, submitted: previous?.submitted }
  // Validate the evidence that survives into the stored review as well. A claim
  // can depend on a parent that was supplied in the candidate but not retained.
  const stored = Object.fromEntries(Object.entries(entries).map(([field, item]) => [field, item.evidence]))
  for (const issue of reviewEvidenceIssues(values, stored)) {
    if (!issues.some(item => item.field === issue.field)) issues.push(issue)
  }
  return { review, issues }
}

export function buildReview(...args: Parameters<typeof prepareReview>): Review {
  return prepareReview(...args).review
}

function reviewEvidenceIssues(values: Candidates, book: EvidenceBook): ReviewIssue[] {
  return provenance(values, book).flatMap(({ field, issue }) =>
    issue && has(book, field) ? [{ field, code: issue }] : [])
}

export function validReview(value: unknown, values: Candidates): value is Review {
  if (!record(value) || !text(value.version) || !record(value.fields) || !record(value.approved)
    || !text(value.approved.actor) || !timestamp(value.approved.at)) return false
  if (value.draftApproval !== undefined && (!record(value.draftApproval) || !text(value.draftApproval.version)
    || !text(value.draftApproval.request) || !text(value.draftApproval.actor) || !timestamp(value.draftApproval.at))) return false
  if (value.submitted !== undefined && (!record(value.submitted) || !text(value.submitted.tokenId)
    || !text(value.submitted.name))) return false
  if (value.conversion !== undefined && !validConversion(value.conversion, {})) return false
  if (value.codecApproval !== undefined) {
    const proof = value.codecApproval
    if (!record(proof) || !keys(proof, ['attemptId', 'reportId', 'disposition', 'baseRevision'])
      || typeof proof.attemptId !== 'string' || !/^v2:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(proof.attemptId)
      || typeof proof.reportId !== 'string' || !/^[a-f0-9]{64}$/.test(proof.reportId)
      || proof.disposition !== 'accepted' && proof.disposition !== 'reviewed'
      || proof.baseRevision !== undefined && !text(proof.baseRevision)) return false
  }
  const book: EvidenceBook = {}
  for (const [key, field] of Object.entries(value.fields)) {
    if (!record(field) || !has(values, key) || stable(values[key]) !== stable(field.value)
      || !text(field.by) || !timestamp(field.at) || !Array.isArray(field.evidence) || !field.evidence.every(validEvidence)) return false
    Object.defineProperty(book, key, { value: field.evidence, enumerable: true })
  }
  return reviewEvidenceIssues(values, book).length === 0
}

export function validConversion(value: unknown, values: Candidates): value is Conversion {
  return record(value) && keys(value, ['attempt', 'file', 'hash', 'converter', 'version', 'locations', 'firstFailure'])
    && text(value.attempt) && text(value.file) && text(value.hash) && /^[a-f0-9]{64}$/i.test(value.hash)
    && text(value.converter) && text(value.version) && record(value.locations)
    && (value.firstFailure === undefined || text(value.firstFailure))
    && Object.values(value.locations).every(place => record(place) && keys(place, ['sheet', 'cells'])
      && text(place.sheet) && text(place.cells) && /^\$?[A-Z]{1,3}\$?[1-9]\d*(?::\$?[A-Z]{1,3}\$?[1-9]\d*)?$/i.test(place.cells))
    && Object.entries(values).every(([key, item]) => item === null || has(value.locations as object, key))
}

export function confirmedTrade(type: string, fields: Candidates, review?: Review) {
  if (!tradeType(type)) return true
  const values = tradeValues(type, fields)
  return !!review && Object.keys(values).every(field => has(review.fields, field)
    && stable(review.fields[field].value) === stable(values[field]))
}

export function usableTrade(type: string, fields: Candidates, review?: Review) {
  return fields.상태 !== '작성중' && fields.상태 !== '취소' && confirmedTrade(type, fields, review)
}

export function cellEvidence(review?: Review) {
  return Object.entries(review?.fields ?? {}).flatMap(([field, item]) =>
    item.evidence.flatMap((evidence, index) => evidence.source.kind === 'cell' ? [{ field, index, evidence }] : []))
}

export function cellEvidenceIssue(review: Review | undefined, targets: Map<string, TradeRecord>) {
  for (const { evidence } of cellEvidence(review)) {
    const { original, version, position } = evidence.source
    const root = targets.get(original)
    const revision = version === 'base' ? undefined : targets.get(version)
    if (!root || version !== 'base' && (revision?.type !== '문서 개정' || revision.fields.원본 !== 'doc:' + original)) {
      return 'evidence-reference'
    }
    const values = tradeValues(root.type, revision ? revision.fields.값 as Candidates : root.fields)
    const prior = (revision ?? root).review?.fields[position]
    if (!prior || !has(values, position) || stable(values[position]) !== stable(evidence.value)) return 'evidence-value-mismatch'
    if (evidence.source.observation) {
      const book = Object.fromEntries(Object.entries((revision ?? root).review?.fields ?? {}).map(([key, row]) => [key, row.evidence]))
      const originalRoots = provenance(values, book).find(row => row.field === position)?.claims.flatMap(claim => claim.observations)
      if (!originalRoots?.some(({ id, controller, path }) => stable({ id, controller, path }) === stable(evidence.source.observation))) {
        return 'evidence-lineage-mismatch'
      }
    } else if (evidence.source.parents?.length) {
      // A cell claim can reuse a verified observation, including the root of a derived copy.
      return 'evidence-lineage-mismatch'
    }
  }
}
