import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { onRequest } from '../functions/api/_middleware'
import { timingRoute } from '../server/request-timing'

test('API timing middleware logs one sanitized event and preserves response or exception', async t => {
  const spy = t.mock.method(console, 'log', () => {})
  const request = new Request('https://fixture.invalid/api/auth/user-private?token=private', {
    method: 'PRIVATE', headers: { Authorization: 'Bearer private' },
  })
  const response = new Response('private body', { status: 409, headers: { 'Set-Cookie': 'session=private' } })
  let calls = 0
  assert.strictEqual(await onRequest({ request, next: async () => { calls++; return response } }), response)
  assert.equal(await response.text(), 'private body')
  const error = new Error('private exception')
  await assert.rejects(onRequest({ request, next: async () => { calls++; throw error } }), failure => failure === error)
  assert.equal(calls, 2)
  assert.equal(spy.mock.calls.length, 2)
  for (const [i, call] of spy.mock.calls.entries()) {
    assert.equal(call.arguments.length, 1)
    const entry = JSON.parse(call.arguments[0] as string)
    assert.deepEqual(Object.keys(entry), ['event', 'route', 'method', 'status', 'durationMs'])
    assert.equal(entry.event, 'kata.pages.request.v1')
    assert.equal(entry.route, '/api/auth/*')
    assert.equal(entry.method, 'OTHER')
    assert.equal(entry.status, [409, null][i])
    assert.ok(Number.isFinite(entry.durationMs) && entry.durationMs >= 0)
    assert.doesNotMatch(call.arguments[0] as string, /private/)
  }
})

test('API middleware keeps the pre-existing Pages invocation routes', () => {
  const root = new URL('../functions/api/', import.meta.url)
  const paths = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter(name => name.endsWith('.ts') && !name.endsWith('_middleware.ts'))
    .map(name => '/api/' + name.replace(/\.ts$/, '').replace('[[path]]', '*')).sort()
  const { include, exclude } = JSON.parse(readFileSync(new URL('../public/_routes.json', import.meta.url), 'utf8'))
  assert.deepEqual([...include].sort(), paths)
  assert.deepEqual(exclude, [])
  for (const path of paths) assert.equal(timingRoute(path), path)
  assert.equal(timingRoute('/api/cell/secret-document-id'), 'other')
})
