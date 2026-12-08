import type { z } from 'zod'
import type { codecLossReportSchema, codecResultSchema } from './codec-contract'
import { provenance, reviewVersion, stable, tradeValues, validEvidence, type Candidate, type EvidenceBook } from './trade-review'
import type { Candidates } from './validator'

export type CodecExecutionResult = z.infer<typeof codecResultSchema>
export type CodecLossReport = z.infer<typeof codecLossReportSchema>
export type CodecDraftReview = { report: CodecLossReport; reportId: string }
export type CodecApproval = { attemptId: string; reportId: string; disposition: 'accepted' | 'reviewed'; baseRevision?: string }

export async function codecDraftReview(report: CodecLossReport): Promise<CodecDraftReview> {
  return { report, reportId: await reviewVersion([report.coverage, report.entries]) }
}

export function codecConfirmation(report: CodecDraftReview, type: string, fields: Candidates, evidence: EvidenceBook,
  selected: readonly string[], baseRevision?: string) {
  if (report.report.entries.some(entry => entry.severity === 'block')) return { reason: 'blocking-codec-loss' } as const
  const reviewFields = report.report.entries.filter(entry => entry.severity === 'review').map(entry => entry.targetField)
  const values = { ...fields, ...tradeValues(type, fields) }
  if (reviewFields.some(field => field === null || !Object.hasOwn(values, field) || !selected.includes(field))) {
    return { reason: 'codec-loss-review-required' } as const
  }
  const needsPair = new Set(reviewFields.filter(field => field !== null))
  if (provenance(values, evidence, needsPair).some(item => needsPair.has(item.field) && item.issue)) {
    return { reason: 'codec-loss-review-required' } as const
  }
  const approval: CodecApproval = { attemptId: report.report.attemptId, reportId: report.reportId,
    disposition: needsPair.size ? 'reviewed' : 'accepted', ...(baseRevision ? { baseRevision } : {}) }
  return { approval } as const
}

export function codecCandidate(result: Extract<CodecExecutionResult, { outcome: 'proposal' }>, submittedAt: string): Candidate | undefined {
  const evidence: EvidenceBook = Object.create(null)
  for (const [index, observation] of result.provenance.observations.entries()) {
    // A codec can attest to a file observation. People add independent evidence in the review path.
    if (observation.kind !== 'file' || observation.targetField === null || observation.value === undefined) continue
    const timestamp = new Date(observation.observedAt).toISOString()
    const claim = { id: result.attemptId + ':' + index, value: observation.value, source: {
      kind: 'file' as const, original: observation.sourceId, version: observation.sha256,
      position: typeof observation.sourcePosition === 'string' ? observation.sourcePosition : stable(observation.sourcePosition),
      observedAt: timestamp, recordedAt: submittedAt, actor: { kind: 'plugin' as const, id: result.codecId },
      observation: { id: observation.sha256, controller: result.codecId, path: 'file:' + observation.sourceId },
    } }
    if (!validEvidence(claim)) return
    const list = evidence[observation.targetField] ??= []
    if (list.length === 16) return
    list.push(claim)
  }
  if (!Object.keys(evidence).length) return
  return { evidence }
}
