import { onRequest as logApi } from '../functions/api/_middleware'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { addCodecNegotiationTools, serveCellMcp } from '../server/cell-mcp'
import { activatePlugin, deactivatePlugin, issuePluginCredential, registerPlugin } from '../server/cell-plugins'
import { initializeCell, openCell, type CellEnv } from '../server/cell-storage'
import { codecSubmissionV2, negotiateCodecSubmission, validateCodecSubmission,
  type CodecSubmissionPin } from '../src/core/codec-submission'
import { tradeValues } from '../src/core/trade-review'
import { importContract, pluginCatalog, reviewChecks } from '../src/core/plugin-store'

const { manifest, releaseHash } = pluginCatalog[0]
const v1 = {
  codecId: manifest.id, implementationVersion: manifest.version, releaseHash, descriptorVersion: 1,
  contract: importContract, operation: 'create', direction: 'output',
  target: { kind: 'builtin', ...manifest.targetTypes[0] },
} satisfies CodecSubmissionPin
const v2 = { ...v1, contract: codecSubmissionV2 } satisfies CodecSubmissionPin
const offer = (supports: CodecSubmissionPin[], requiresLossReport = false) => ({ supports, requiresLossReport })

const actor = 'p22-fixture'
const attemptId = 'v2:22000000-0000-4000-8000-000000000001'
const fixtureBytes = readFileSync(new URL('./fixtures/p22-codec-v2.jsonl', import.meta.url), 'utf8').trimEnd().split('\n')
const [proposalWire, failureWire, artifactWire] = fixtureBytes.map(line => JSON.parse(line))
const { result: proposal } = proposalWire.params.arguments
const renderPin = artifactWire.params.arguments.selection as CodecSubmissionPin

async function fixture(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const database = {
    prepare(sql: string) {
      return { bind(...values: string[]) {
        return {
          execute() {
            const statement = db.prepare(sql)
            if (statement.columns().length) return { success: true, results: statement.all(...values) }
            return { success: true, meta: { changes: Number(statement.run(...values).changes) } }
          },
          async raw() {
            const statement = db.prepare(sql)
            statement.setReturnArrays(true)
            return statement.all(...values)
          },
        }
      } }
    },
    async batch(statements: { execute(): unknown }[]) {
      db.exec('BEGIN')
      try {
        const results = statements.map(statement => statement.execute())
        db.exec('COMMIT')
        return results
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
  }
  const env = { ACCOUNTS_DB: database, LOCAL_CELLS_DB: database } as unknown as CellEnv
  for (const name of ['0000_accounts', '0001_cells']) {
    db.exec(readFileSync(new URL('../migrations/accounts/' + name + '.sql', import.meta.url), 'utf8'))
  }
  const cell = openCell(env, 'local_' + '2'.repeat(48))
  db.prepare('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)')
    .run(actor, actor, actor + '@invalid.example')
  db.prepare('INSERT INTO cells (user_id, cell_db_id, created_at) VALUES (?, ?, 0)').run(actor, cell.id)
  await initializeCell(cell)
  const registration = await registerPlugin(cell, actor, manifest, releaseHash)
  await activatePlugin(cell, actor, registration.id, [...reviewChecks])
  const credential = await issuePluginCredential(cell, actor, registration.id)

  async function send(raw: string, negotiation: boolean, observe = false) {
    const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      Authorization: 'Bearer ' + credential })
    if (negotiation) headers.set('Kata-Codec-Negotiation', '1')
    const request = new Request('http://localhost/api/mcp', { method: 'POST', headers, body: Buffer.from(raw) })
    const execute = () => serveCellMcp({ env, request })
    const response = await (observe ? logApi({ request, next: execute }) : execute())
    return { status: response.status, body: await response.json() }
  }
  async function call(name: string, args: unknown, negotiation = true) {
    const response = await send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name, arguments: args } }), negotiation)
    return response.body.result?.structuredContent ?? response.body
  }
  async function count() {
    return (await cell.rows(`SELECT
      (SELECT count(*) FROM ${cell.table('plugin_registrations')} WHERE active=1) AS active,
      (SELECT count(*) FROM ${cell.table('import_attempts')}) AS attempts,
      (SELECT count(*) FROM ${cell.table('drafts')}) AS drafts,
      (SELECT count(*) FROM ${cell.table('documents')}) AS documents`))[0]
  }
  return { cell, registration, count, call, send }
}

test('v1-only and v1/dual overlap select v1 and reject required reports', async t => {
  const f = await fixture(t)
  for (const [left, right] of [[[v1], [v1]], [[v1, v2], [v1]], [[v1], [v1, v2]]]) {
    assert.deepEqual(negotiateCodecSubmission(offer(left), right), { valid: true, selection: v1 })
    assert.deepEqual(negotiateCodecSubmission(offer(left, true), right), {
      valid: false, stage: 'negotiation', reason: 'loss-report-required',
    })
  }
  assert.deepEqual(await f.call('negotiate_codec_submission', offer([v1])), { valid: true, selection: v1 })
  assert.equal((await f.call('negotiate_codec_submission', offer([v1], true))).reason, 'loss-report-required')
  const list = await f.send('{"jsonrpc":"2.0","id":1,"method":"tools/list"}', false)
  assert.deepEqual(list.body.result.tools.map((tool: {name: string}) => tool.name).sort(),
    ['estimate_propose', 'record_import_failure'])
  const legacy = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"record_import_failure","arguments":{"id":"22000000-0000-4000-8000-000000000001","file":"fixture.xlsx","hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","converter":"kata-plugin-xlsx","version":"0.3.2","stage":"read","reason":"fixture"}}}'
  const before = await f.send(legacy, false)
  assert.deepEqual(before.body.result.structuredContent, { id: '22000000-0000-4000-8000-000000000001' })
  await f.call('negotiate_codec_submission', offer([v1]))
  assert.deepEqual(await f.send(legacy, false), before)
  assert.deepEqual({ ...await f.count() }, { active: 1, attempts: 1, drafts: 0, documents: 0 })
})

test('explicit v2 registration validates one result, selects v2 deterministically and rechecks selection', async t => {
  const f = await fixture(t)
  for (const supports of [[v2], [v1, v2], [v2, v1]]) {
    const request = offer(supports)
    assert.deepEqual(await f.call('negotiate_codec_submission', request), { valid: true, selection: v2 })
    assert.deepEqual(negotiateCodecSubmission(request, [v2, v1]), { valid: true, selection: v2 })
  }
  for (const [index, wire] of [proposalWire, failureWire].entries()) {
    const response = await f.send(fixtureBytes[index], true)
    assert.equal(response.status, 200)
    assert.deepEqual(response.body.result?.structuredContent, { valid: true, selection: v2,
      reportVersion: 1, result: wire.params.arguments.result })
  }
  // An isolated explicit render grant exercises the same codec-result
  // validator. The XLSX credential never authorizes the render operation.
  assert.equal(renderPin.releaseHash, createHash('sha256').update('p22-registered-render-fixture').digest('hex'))
  const render = artifactWire.params.arguments
  const server = new Server({ name: 'p22-render-fixture', version: '1' }, { capabilities: { tools: {} } })
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  addCodecNegotiationTools(server, async () => [renderPin])
  await server.connect(transport)
  try {
    const response = await transport.handleRequest(new Request('http://localhost/mcp', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: Buffer.from(fixtureBytes[2]),
    }))
    const result = (await response.json()).result?.structuredContent
    assert.equal(response.status, 200)
    assert.deepEqual(result, { valid: true, selection: renderPin, reportVersion: 1, result: render.result })
    assert.deepEqual(Buffer.from(result.result.artifact.base64, 'base64'), Buffer.from(render.result.artifact.base64, 'base64'))
  } finally {
    await server.close()
  }
  const foreignSkin = { ...render, result: { ...render.result,
    artifact: { ...render.result.artifact, skin: { id: 'foreign', version: '1.0.0' } } } }
  assert.equal(validateCodecSubmission(foreignSkin, [renderPin]).reason, 'result-outside-registration')
  assert.equal((await f.send(fixtureBytes[2], true)).body.result?.structuredContent.reason, 'no-common-registration')
  const args = proposalWire.params.arguments
  for (const [sample, path] of [
    [{ ...proposal, lossReport: { ...proposal.lossReport, attemptId: attemptId + '-wrong' } }, '/lossReport/attemptId'],
    [{ ...proposal, failure: { stage: 'read', reason: 'mixed result' } }, '/failure'],
  ] as const) {
    const rejected = await f.call('validate_codec_result_v2', { ...args, result: sample })
    assert.equal(rejected.reason, 'invalid-codec-result')
    assert.ok(rejected.issues.some((issue: {path: string}) => issue.path === path))
  }
  assert.deepEqual({ ...await f.count() }, { active: 1, attempts: 0, drafts: 0, documents: 0 })
})

test('incompatible grants and downgrade do not activate or write', async t => {
  const f = await fixture(t)
  for (const remote of [v1, { ...v2, releaseHash: 'f'.repeat(64) }, { ...v2, implementationVersion: '0.3.1' },
    { ...v2, target: { ...v2.target, typeVersion: 1 } }, renderPin] satisfies CodecSubmissionPin[]) {
    for (const [from, to] of [[v2, remote], [remote, v2]]) {
      assert.equal(negotiateCodecSubmission(offer([from]), [to]).reason, 'no-common-registration')
    }
  }
  assert.equal(negotiateCodecSubmission(offer([v2]), []).reason, 'no-common-registration')
  assert.equal((await f.call('negotiate_codec_submission', offer([{ ...v2, releaseHash: 'f'.repeat(64) }]))).reason,
    'no-common-registration')
  assert.equal((await f.call('negotiate_codec_submission', { supports: [{ ...v2, descriptorVersion: 2 }],
    requiresLossReport: false })).reason, 'invalid-offer')
  assert.equal((await f.call('validate_codec_result_v2', { ...proposalWire.params.arguments, selection: v1 })).reason,
    'selection-mismatch')
  await assert.rejects(registerPlugin(f.cell, actor, { ...manifest, requiredContract: codecSubmissionV2 }, releaseHash),
    /unsupported-contract-or-target/)

  const badReport = { ...proposal, lossReport: { ...proposal.lossReport, attemptId: 'different' } }
  assert.equal((await f.call('validate_codec_result_v2', { ...proposalWire.params.arguments, result: badReport })).reason,
    'invalid-codec-result')
  const legacy = { id: attemptId, file: 'fixture.xlsx', hash: 'a'.repeat(64),
    converter: v1.codecId, version: v1.implementationVersion, stage: 'read', reason: 'report stripped' }
  assert.equal((await f.call('record_import_failure', legacy, false)).error.code, -32602)
  const fields = { 건명: 'Fixture', 거래처: 'Fixture', 담당: 'Fixture', 유효기한: '2026-12-31', 상태: '승인',
    항목: [{ 품목: 'Part', 수량: 1, 단가: 100 }], 소비세: 10 }
  const values = tradeValues('견적서', fields)
  const observedAt = '2026-12-07T00:00:00Z'
  const evidence = Object.fromEntries(Object.entries(values).map(([field, value]) => [field, [{
    id: 'file:' + field, value, source: { kind: 'file', original: legacy.file, version: legacy.hash,
      position: 'Sheet!A1', observedAt, recordedAt: observedAt, actor: { kind: 'plugin', id: actor } },
  }]]))
  const locations = Object.fromEntries(Object.keys(values).map(field => [field, { sheet: 'Sheet', cells: 'A1' }]))
  const legacyProposal = (id: string) => ({ input: 'plugin', proposalId: id, fields,
    candidate: { evidence, conversion: { attempt: id, converter: v1.codecId, version: v1.implementationVersion,
      file: legacy.file, hash: legacy.hash, locations } } })
  assert.match((await f.call('estimate_propose', legacyProposal(attemptId), false)).error.message, /Invalid candidate/)
  assert.deepEqual({ ...await f.count() }, { active: 1, attempts: 0, drafts: 0, documents: 0 })
  await deactivatePlugin(f.cell, actor, f.registration.id)
  assert.equal((await f.send(fixtureBytes[0], true)).status, 401)
  assert.deepEqual({ ...await f.count() }, { active: 0, attempts: 0, drafts: 0, documents: 0 })

  // Positive control: the v1 payload is otherwise valid in a fresh cell.
  const control = await fixture(t)
  const controlId = '22000000-0000-4000-8000-000000000011'
  assert.equal((await control.call('estimate_propose', legacyProposal(controlId), false)).draftId, controlId)
})

test('a codec rejection returned over HTTP 200 logs only the fixed error category', async t => {
  const f = await fixture(t)
  const spy = t.mock.method(console, 'log', () => {})
  const response = await f.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'validate_codec_result_v2', arguments: { confidential: 'someone@private.example' } } }), true, true)
  assert.equal(response.status, 200)
  assert.equal(response.body.result.structuredContent.valid, false)
  assert.equal(spy.mock.calls.length, 1)
  const line = spy.mock.calls[0].arguments[0] as string
  const log = JSON.parse(line)
  assert.equal(log.error_kind, 'codec_validation')
  assert.deepEqual([log.method, log.route, log.status], ['POST', '/api/mcp', 200])
  assert.ok(log.db_query_count > 0)
  assert.doesNotMatch(line, /someone|private|confidential|authorization|token|invalid-v2-envelope/)
})
