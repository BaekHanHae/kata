import { z } from 'zod'
import { validateCodecResult } from './codec-contract'
import { importContract } from './plugin-store'
import { canonicalFields } from './sync-documents'

export const codecSubmissionV2 = { id: 'kata-mcp-codec-result', version: 2 } as const
export const lossReportVersion = 1
const v1Contract = z.strictObject({ id: z.literal(importContract.id), version: z.literal(importContract.version) })
const v2Contract = z.strictObject({ id: z.literal(codecSubmissionV2.id), version: z.literal(codecSubmissionV2.version) })

const pinFields = {
  codecId: z.string().min(1),
  implementationVersion: z.string().min(1),
  releaseHash: z.string().regex(/^[0-9a-f]{64}$/),
  descriptorVersion: z.literal(1),
  direction: z.literal('output'),
  target: z.strictObject({ kind: z.literal('builtin'), typeName: z.string().min(1), typeVersion: z.int().positive() }),
}
const pin = z.discriminatedUnion('operation', [
  z.strictObject({ ...pinFields, operation: z.literal('create'), contract: z.union([v1Contract, v2Contract]) }),
  z.strictObject({ ...pinFields, operation: z.literal('render'), contract: v2Contract,
    skin: z.strictObject({ id: z.string().min(1), version: z.string().min(1) }), mediaType: z.literal('application/pdf') }),
])
export type CodecSubmissionPin = z.infer<typeof pin>
const offer = z.strictObject({ supports: z.array(pin).min(1).max(16), requiresLossReport: z.boolean() })
const submission = z.strictObject({
  offer, selection: pin, reportVersion: z.literal(lossReportVersion), result: z.unknown(),
})
const v2Attempt = /^v2:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

export function negotiateCodecSubmission(request: unknown, registered: readonly CodecSubmissionPin[]) {
  const parsed = offer.safeParse(request)
  if (!parsed.success) return { valid: false, stage: 'negotiation', reason: 'invalid-offer' } as const
  const wanted = new Set(parsed.data.supports.map(canonicalFields))
  const common = registered.filter(entry => wanted.has(canonicalFields(entry)))
  // A single request negotiates one operation/release/target. Higher version
  // wins only among common credentials for that same operation/release/target.
  const identities = new Set(common.map(({ contract: _contract, ...entry }) => canonicalFields(entry)))
  if (identities.size > 1) return { valid: false, stage: 'negotiation', reason: 'ambiguous-offer' } as const
  const selection = common.find(entry => entry.contract.version === 2)
    ?? (!parsed.data.requiresLossReport ? common.find(entry => entry.contract.version === 1) : undefined)
  if (selection) return { valid: true, selection } as const
  return { valid: false, stage: 'negotiation',
    reason: common.length ? 'loss-report-required' : 'no-common-registration' } as const
}

export function validateCodecSubmission(request: unknown, registered: readonly CodecSubmissionPin[]) {
  const parsed = submission.safeParse(request)
  if (!parsed.success) return { valid: false, stage: 'envelope', reason: 'invalid-v2-envelope' } as const
  const { offer, selection, result, reportVersion } = parsed.data
  const agreement = negotiateCodecSubmission(offer, registered)
  if (!agreement.valid) return agreement
  const expected = agreement.selection
  if (expected.contract.version !== 2 || canonicalFields(selection) !== canonicalFields(expected)) {
    return { valid: false, stage: 'negotiation', reason: 'selection-mismatch' } as const
  }
  const checked = validateCodecResult(result)
  if (!checked.valid) return { valid: false, stage: 'result', reason: 'invalid-codec-result', issues: checked.issues } as const
  const value = checked.value
  if (!v2Attempt.test(value.attemptId)) {
    return { valid: false, stage: 'result', reason: 'invalid-v2-attempt-id' } as const
  }
  if (value.codecId !== expected.codecId || value.version !== expected.implementationVersion
    || value.documentType && canonicalFields(value.documentType) !== canonicalFields(expected.target)
    || value.outcome === 'proposal' && (expected.operation !== 'create' || value.proposal.kind !== 'create')
    || value.outcome === 'artifact' && (expected.operation !== 'render'
      || value.artifact.mediaType !== expected.mediaType || canonicalFields(value.artifact.skin) !== canonicalFields(expected.skin))) {
    return { valid: false, stage: 'result', reason: 'result-outside-registration' } as const
  }
  return { valid: true, selection: expected, reportVersion, result: value } as const
}
