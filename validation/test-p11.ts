import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isLossless, validateCodecDescriptor, validateCodecLossReport, validateCodecResult } from '../src/core/codec-contract'

const type = { kind: 'builtin', typeName: '견적서', typeVersion: 2 }
const reference = { kind: 'local', path: 'schemas/estimate.json', version: 1 }
const mediaType = 'application/json'
const descriptor = {
  descriptorVersion: 1,
  codecId: 'kata-plugin-xlsx',
  version: '0.3.2',
  execution: 'transport',
  transportContract: { id: 'kata-mcp-import', version: 1 },
  formats: {
    input: [{ kind: 'file', mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      profile: '활성 시트의 견적 양식', extensions: ['.xlsx'] }],
    output: [{ kind: 'data', mediaType, profile: '견적 제안' }],
  },
  types: [{ type, direction: 'output' }],
  capabilities: ['read', 'convert'],
  inputSchema: { operation: 'create', schema: { kind: 'inline', version: 1, fields: {
    거래처: { type: 'string', required: true, source: 'file', constraints: ['비어 있지 않음'], position: '見積書!B2' },
    건명: { type: 'string', required: true, source: 'person', constraints: [] },
  } } },
  outputSchema: { success: 'proposal', proposal: reference, failure: reference },
  validation: ['preflight', 'core', 'output'].map(stage => ({ stage, rejectionReasons: ['invalid-' + stage] })),
  lossPolicy: { checked: ['활성 시트'], unassessed: ['다른 시트는 추출 범위 밖'] },
  provenance: { sourceKinds: ['file'] },
  permissions: { read: ['제공된 파일 복사본'], tools: ['estimate_propose'], outputs: [], requiredConnections: [] },
}

test('P1-1 declaration enforces all 11 contract categories', async t => {
  assert.equal(validateCodecDescriptor(descriptor).valid, true)
  const categories = {
    'Codec ID': 'codecId', Version: 'descriptorVersion', 'Supported Formats': 'formats', 'Supported Types': 'types',
    Capabilities: 'capabilities', 'Input Schema': 'inputSchema', 'Output Schema': 'outputSchema',
    Validation: 'validation', 'Loss Report': 'lossPolicy', Provenance: 'provenance', Permissions: 'permissions',
  } as const
  for (const [category, key] of Object.entries(categories)) await t.test(category, () => {
    const { [key]: omitted, ...missing } = descriptor
    assert.ok(omitted)
    const result = validateCodecDescriptor(missing)
    assert.equal(result.valid, false)
    if (!result.valid) assert.ok(result.issues.some(issue => issue.path === '/' + key && issue.reason.length))
  })
})

test('P1-1 descriptor enforces exact versions, conditional fields and bounded permissions', () => {
  const contextField = { type: 'object', required: true, source: 'document', constraints: [] }
  for (const [operation, fields, outputSchema] of [
    ['change', { baseDocumentId: { ...contextField, type: 'string' }, baseRevisionId: { ...contextField, type: 'string' },
      changes: { ...contextField, type: 'array' } }, descriptor.outputSchema],
    ['render', { allowedFields: contextField, documentType: contextField, skin: contextField },
      { success: 'artifact', artifact: reference, failure: reference }],
  ] as const) {
    assert.equal(validateCodecDescriptor({
      ...descriptor, inputSchema: { operation, schema: { kind: 'inline', version: 1, fields } }, outputSchema,
    }).valid, true)
  }
  const cases = [
    [{ ...descriptor, version: '^0.3.2' }, '/version'],
    [{ ...descriptor, transportContract: undefined }, '/transportContract'],
    [{ ...descriptor, transportContract: { ...descriptor.transportContract, version: 'latest' } }, '/transportContract/version'],
    [{ ...descriptor, types: [{ type: { ...type, kind: 'custom', typeKey: 'fixture' }, direction: 'output' }] }, '/types/0/type/definitionRevision'],
    [{ ...descriptor, formats: { ...descriptor.formats, input: [{ ...descriptor.formats.input[0], extensions: [] }] } }, '/formats/input/0/extensions'],
    [{ ...descriptor, inputSchema: { ...descriptor.inputSchema, operation: 'change' } }, '/inputSchema/schema/fields/baseRevisionId'],
    [{ ...descriptor, inputSchema: { ...descriptor.inputSchema, operation: 'render' } }, '/inputSchema/schema/fields/skin'],
    [{ ...descriptor, permissions: { ...descriptor.permissions, cellDirectWrite: true } }, '/permissions/cellDirectWrite'],
  ] as const
  for (const [sample, path] of cases) {
    const result = validateCodecDescriptor(sample)
    assert.equal(result.valid, false, path)
    if (!result.valid) assert.ok(result.issues.some(issue => issue.path === path && issue.reason.length), path)
  }
})

const lossReport = { attemptId: 'attempt-1', coverage: { checked: ['합계 위치'], unassessed: [] }, entries: [] }
const common = {
  attemptId: lossReport.attemptId, codecId: descriptor.codecId, version: descriptor.version,
  documentType: type, lossReport, provenance: { attempt: { kind: 'initial' }, observations: [{
    kind: 'file', sourceId: 'test-file', sha256: 'a'.repeat(64), sourcePosition: '見積書!E13',
    targetField: '합계', value: '66000', observer: 'fixture', observedAt: '2026-12-05T00:00:00Z',
  }] },
}
const proposal = { kind: 'create', fields: { 합계: '66000' } }
const artifact = { filename: 'fixture.pdf', mediaType: 'application/pdf', base64: 'JVBERg==',
  document: { documentId: 'quote-fixture', revisionId: 'revision-1' }, skin: { id: 'quotation', version: '1.0.0' } }
const failure = { stage: 'read', reason: '파일을 열 수 없음', unknownTypeReason: '파일을 읽기 전에 실패' }

test('P1-1 accepts exactly one of three results and rejects mixed or missing results', async t => {
  for (const [outcome, payload] of Object.entries({ proposal, artifact, failure })) await t.test(outcome, () => {
    assert.equal(validateCodecResult({ ...common, outcome, [outcome]: payload }).valid, true)
  })
  for (const [name, sample, path] of [
    ['mixed', { ...common, outcome: 'proposal', proposal, artifact }, '/artifact'],
    ['missing', { ...common }, '/outcome'],
  ] as const) await t.test(name, () => {
    const result = validateCodecResult(sample)
    assert.equal(result.valid, false)
    if (!result.valid) assert.ok(result.issues.some(issue => issue.path === path && issue.reason.length))
  })
})

test('P1-1 checks cross-field identity, retry, unavailable metadata and blocking artifact loss', () => {
  const unavailable = {
    ...common, outcome: 'failure', documentType: null, failure,
    provenance: { attempt: { kind: 'initial' }, observations: [], unavailableReason: '원본을 열 수 없음' },
    lossReport: { ...lossReport, coverage: { checked: [], unassessed: ['파일 읽기 실패로 원본 전체 미조사'] } },
  }
  assert.equal(validateCodecResult(unavailable).valid, true)
  for (const [result, path] of [
    [{ ...unavailable, lossReport }, '/lossReport/coverage/unassessed'],
    [{ ...unavailable, failure: { stage: 'read', reason: '파일을 열 수 없음' } }, '/failure/unknownTypeReason'],
    [{ ...common, outcome: 'proposal', proposal, attemptId: 'another' }, '/lossReport/attemptId'],
    [{ ...common, outcome: 'proposal', proposal, provenance: { ...common.provenance,
      attempt: { kind: 'retry', firstFailure: common.attemptId } } }, '/provenance/attempt/firstFailure'],
    [{ ...common, outcome: 'artifact', artifact, lossReport: { ...lossReport, entries: [{
      kind: 'layout', sourcePosition: 'PDF 1쪽', targetField: '합계', effect: '잘림', severity: 'block', action: '스킨 수정',
    }] } }, '/artifact'],
  ] as const) {
    const checked = validateCodecResult(result)
    assert.equal(checked.valid, false)
    if (!checked.valid) assert.ok(checked.issues.some(issue => issue.path === path), path)
  }
})

test('P1-1 checks seven observed loss kinds and one unassessed-only report', async t => {
  for (const [kind, sourcePosition, targetField, effect, severity, action] of [
    ['formula', '見積書!E13', '합계', '수식 캐시 없음', 'block', '재계산본 요청'],
    ['merged-cell', '見積書!B6:B7', '품목', '행 대응이 모호함', 'review', '앵커 확인'],
    ['formatting', '見積書!B2', '거래처', '선행 0 누락', 'review', '표시 형식 확인'],
    ['image', '見積書!F1', null, '장식 이미지 빠짐', 'info', '원본 이미지 표시'],
    ['unmapped', '支払条件!A1:B10', null, '추가 시트가 매핑되지 않음', 'review', '조건 대조'],
    ['semantic', '문장 8–15자', '비고', '부정 어구 누락', 'review', '부정 여부 확인'],
    ['layout', 'PDF 1쪽 합계', '합계', '금액 잘림', 'block', '스킨 수정'],
  ]) await t.test(String(kind), () => {
    const entry = { kind, sourcePosition, targetField, effect, severity, action }
    const result = validateCodecLossReport({ ...lossReport, entries: [entry] })
    assert.ok(result.valid)
    assert.deepEqual(result.value.entries, [entry])
    assert.equal(isLossless(result.value), false)
    for (const key of ['sourcePosition', 'effect', 'action'] as const) {
      const invalid = validateCodecLossReport({ ...lossReport, entries: [{ ...entry, [key]: undefined }] })
      assert.equal(invalid.valid, false)
      if (!invalid.valid) assert.ok(invalid.issues.some(issue => issue.path === '/entries/0/' + key))
    }
  })
  await t.test('unassessed only', () => {
    const sample = { ...lossReport, coverage: { checked: [], unassessed: ['이미지는 지원 프로필 밖'] } }
    const result = validateCodecLossReport(sample)
    assert.ok(result.valid)
    assert.deepEqual(result.value, sample)
    assert.equal(isLossless(result.value), false)
    const partial = validateCodecLossReport({ ...sample, coverage: { ...sample.coverage, checked: ['합계 위치'] } })
    assert.ok(partial.valid)
    assert.equal(isLossless(partial.value), false)
  })
  const checked = validateCodecLossReport(lossReport)
  assert.ok(checked.valid)
  assert.equal(isLossless(checked.value), true)
})
