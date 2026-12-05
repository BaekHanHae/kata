import { z } from 'zod'

const text = z.string().regex(/\S/, 'Expected nonblank text')
const id = z.string().regex(/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/, 'Expected a stable identifier')
const version = z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/, 'Expected an exact major.minor.patch release')
const revision = z.int().positive()
const sha256 = z.string().regex(/^[a-f0-9]{64}$/i, 'Expected a SHA-256 digest')
const mediaType = z.string().regex(/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/, 'Expected a MIME type')
const pinnedVersion = z.strictObject({ id, version: revision })
const namedRelease = z.strictObject({ id, version })
const documentRevision = z.strictObject({ documentId: text, revisionId: text })
const typeFields = { typeName: text, typeVersion: revision }
const documentType = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('builtin'), ...typeFields }),
  z.strictObject({ kind: z.literal('custom'), ...typeFields, typeKey: text, definitionRevision: revision }),
])
const format = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('data'), mediaType, profile: text }),
  z.strictObject({ kind: z.literal('file'), mediaType, profile: text,
    extensions: z.array(z.string().regex(/^\.[a-z0-9]+$/, 'Expected a file extension')).min(1) }),
])

const field = z.strictObject({
  type: z.enum(['string', 'number', 'integer', 'boolean', 'object', 'array']),
  required: z.boolean(),
  source: z.enum(['person', 'file', 'document', 'text', 'system']),
  constraints: z.array(text),
  position: text.optional(),
}).superRefine((entry, ctx) => {
  if (entry.source === 'file' && !entry.position) {
    ctx.addIssue({ code: 'custom', path: ['position'], message: 'File observations require a source position' })
  }
})
const schemaRef = z.strictObject({
  kind: z.literal('local'),
  path: z.string().regex(/^(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)+$/, 'Expected a relative local schema path'),
  version: revision,
})
const inputSchema = z.strictObject({
  operation: z.enum(['create', 'change', 'render']),
  schema: z.discriminatedUnion('kind', [
    schemaRef,
    z.strictObject({ kind: z.literal('inline'), version: revision, fields: z.record(text, field) }),
  ]),
}).superRefine(({ operation, schema }, ctx) => {
  if (schema.kind !== 'inline') return
  const required = {
    create: [],
    change: ['baseDocumentId', 'baseRevisionId', 'changes'],
    render: ['allowedFields', 'documentType', 'skin'],
  }[operation]
  for (const name of required) {
    if (schema.fields[name]?.required !== true) {
      ctx.addIssue({ code: 'custom', path: ['schema', 'fields', name], message: 'Required for this operation' })
    }
  }
})
const outputSchema = z.discriminatedUnion('success', [
  z.strictObject({ success: z.literal('proposal'), proposal: schemaRef, failure: schemaRef }),
  z.strictObject({ success: z.literal('artifact'), artifact: schemaRef, failure: schemaRef }),
])
const stage = <T extends string>(name: T) => z.strictObject({ stage: z.literal(name), rejectionReasons: z.array(text).min(1) })
const coverage = z.strictObject({ checked: z.array(text), unassessed: z.array(text) })
const position = z.union([text, z.strictObject({ scope: z.literal('document'), reason: text })])

export const codecDescriptorSchema = z.strictObject({
  descriptorVersion: z.literal(1),
  codecId: id,
  version,
  releaseHash: sha256.optional(),
  execution: z.enum(['local', 'transport']),
  transportContract: pinnedVersion.optional(),
  formats: z.strictObject({ input: z.array(format).min(1), output: z.array(format).min(1) }),
  types: z.array(z.strictObject({ type: documentType, direction: z.enum(['input', 'output']) })).min(1),
  capabilities: z.array(z.enum(['read', 'convert', 'write'])).min(1),
  inputSchema,
  outputSchema,
  validation: z.tuple([stage('preflight'), stage('core'), stage('output')]),
  lossPolicy: coverage,
  provenance: z.strictObject({ sourceKinds: z.array(z.enum(['file', 'document', 'calculation', 'text', 'person'])).min(1) }),
  permissions: z.strictObject({
    read: z.array(text),
    tools: z.array(id.or(z.string().regex(/^[a-z][a-z0-9_]*$/))),
    outputs: z.array(mediaType),
    requiredConnections: z.array(z.strictObject({ kind: z.enum(['external-api', 'local-llm']), id })),
  }),
}).superRefine(({ inputSchema, outputSchema, execution, transportContract }, ctx) => {
  if ((execution === 'transport') !== !!transportContract) {
    ctx.addIssue({ code: 'custom', path: ['transportContract'], message: 'Required for transport execution only' })
  }
  if (outputSchema.success !== (inputSchema.operation === 'render' ? 'artifact' : 'proposal')) {
    ctx.addIssue({ code: 'custom', path: ['outputSchema', 'success'], message: 'Result kind must match the input operation' })
  }
})

export const codecLossReportSchema = z.strictObject({
  attemptId: text,
  coverage,
  entries: z.array(z.strictObject({
    kind: z.enum(['formula', 'merged-cell', 'formatting', 'image', 'unmapped', 'semantic', 'layout']),
    sourcePosition: position,
    targetField: text.nullable(),
    effect: text,
    severity: z.enum(['info', 'review', 'block']),
    action: text,
  })),
})

const observed = {
  sourcePosition: position,
  targetField: text.nullable(),
  observer: text,
  observedAt: z.iso.datetime({ offset: true }),
  value: z.json().optional(),
}
const observation = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('file'), sourceId: text, sha256, ...observed }),
  z.strictObject({ kind: z.literal('document'), ...documentRevision.shape, ...observed }),
  z.strictObject({ kind: z.literal('calculation'), sourceId: text, sourceVersion: text, inputs: z.array(text).min(1), ...observed }),
  z.strictObject({ kind: z.enum(['text', 'person']), sourceId: text, sourceVersion: text, ...observed }),
])
const attempt = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('initial') }),
  z.strictObject({ kind: z.literal('retry'), firstFailure: text }),
])
const provenance = z.strictObject({ attempt, observations: z.array(observation).min(1) })
const resultFields = { attemptId: text, codecId: id, version, documentType, provenance, lossReport: codecLossReportSchema }
const proposal = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('create'), fields: z.record(text, z.json()) }),
  z.strictObject({ kind: z.literal('change'), baseDocumentId: text, baseRevisionId: text,
    changes: z.array(z.strictObject({ field: text, previous: z.json(), candidate: z.json() })).min(1) }),
])

export const codecResultSchema = z.discriminatedUnion('outcome', [
  z.strictObject({ ...resultFields, outcome: z.literal('proposal'), proposal }),
  z.strictObject({ ...resultFields, outcome: z.literal('artifact'), artifact: z.strictObject({
    filename: text, mediaType, base64: z.base64().min(4), document: documentRevision, skin: namedRelease,
  }) }),
  z.strictObject({
    ...resultFields,
    outcome: z.literal('failure'),
    documentType: documentType.nullable(),
    provenance: z.union([provenance, z.strictObject({ attempt, observations: z.tuple([]), unavailableReason: text })]),
    failure: z.strictObject({ stage: text, reason: text, unknownTypeReason: text.optional() }),
  }),
]).superRefine((result, ctx) => {
  if (result.attemptId !== result.lossReport.attemptId) {
    ctx.addIssue({ code: 'custom', path: ['lossReport', 'attemptId'], message: 'Must match the execution attempt' })
  }
  const history = result.provenance.attempt
  if (history.kind === 'retry' && history.firstFailure === result.attemptId) {
    ctx.addIssue({ code: 'custom', path: ['provenance', 'attempt', 'firstFailure'], message: 'Retry requires a different attempt ID' })
  }
  if (result.outcome === 'failure') {
    if (result.documentType === null && !result.failure.unknownTypeReason) {
      ctx.addIssue({ code: 'custom', path: ['failure', 'unknownTypeReason'], message: 'Explain why the type is unknown' })
    }
    if ((result.documentType === null || !result.provenance.observations.length) && !result.lossReport.coverage.unassessed.length) {
      ctx.addIssue({ code: 'custom', path: ['lossReport', 'coverage', 'unassessed'], message: 'Report the unassessed scope' })
    }
  }
  if (result.outcome === 'artifact' && result.lossReport.entries.some(entry => entry.severity === 'block')) {
    ctx.addIssue({ code: 'custom', path: ['artifact'], message: 'Blocking loss requires a failure result' })
  }
  if (result.outcome === 'proposal' && !result.provenance.observations.some(entry => entry.targetField !== null && entry.value !== undefined)) {
    ctx.addIssue({ code: 'custom', path: ['provenance', 'observations'], message: 'Proposal requires a field observation and its value' })
  }
})

function pointer(path: PropertyKey[]) {
  return path.map(key => '/' + String(key).replaceAll('~', '~0').replaceAll('/', '~1')).join('')
}

function check<T>(schema: z.ZodType<T>, value: unknown) {
  const result = schema.safeParse(value)
  if (result.success) return { valid: true as const, value: result.data }
  return { valid: false as const, issues: result.error.issues.flatMap(issue => {
    const paths = issue.code === 'unrecognized_keys' ? issue.keys.map(key => [...issue.path, key]) : [issue.path]
    return paths.map(path => ({ path: pointer(path), code: issue.code, reason: issue.message }))
  }) }
}

export const validateCodecDescriptor = (value: unknown) => check(codecDescriptorSchema, value)
export const validateCodecResult = (value: unknown) => check(codecResultSchema, value)
export const validateCodecLossReport = (value: unknown) => check(codecLossReportSchema, value)

export function isLossless(report: z.infer<typeof codecLossReportSchema>) {
  return report.coverage.checked.length > 0 && report.coverage.unassessed.length === 0 && report.entries.length === 0
}

export type CodecDescriptor = z.infer<typeof codecDescriptorSchema>
