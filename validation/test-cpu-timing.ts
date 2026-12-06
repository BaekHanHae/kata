import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { onRequest } from '../functions/api/_middleware'
import { timingRoute, type AuthTiming } from '../server/request-timing'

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

test('session initialization timing emits only fixed labels for the exact GET route', async t => {
  const spy = t.mock.method(console, 'log', () => {})
  const origin = 'https://fixture.invalid'
  const session = '/api/auth/get-session'
  const cases = [
    { path: session + '?private=value', method: 'GET', value: 'fresh', expected: 'fresh' },
    { path: session, method: 'GET', value: 'reused', expected: 'reused' },
    { path: session, method: 'GET', value: 'private', expected: undefined },
    { path: session, method: 'POST', value: 'reused', expected: undefined },
    { path: '/api/cell/status', method: 'GET', value: 'reused', expected: undefined },
  ]
  const response = Response.json(null)
  for (const { path, method, value } of cases) {
    assert.strictEqual(await onRequest({
      request: new Request(origin + path, { method }),
      next: async () => response,
      authTiming: { initialization: value as AuthTiming['initialization'] },
    }), response)
  }
  assert.equal(spy.mock.calls.length, cases.length)
  for (const [index, call] of spy.mock.calls.entries()) {
    const log = call.arguments[0] as string
    assert.equal(JSON.parse(log).authInitialization, cases[index].expected)
    assert.doesNotMatch(log, /private|fixture\.invalid/)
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

test('packaged Pages Worker only changes dispatch for the exact session GET', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'kata-auth-packaging-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const source = join(directory, 'generated.js')
  const output = join(directory, '_worker.js')
  const fixture = `
    const auth = ({ env, request, authTiming }) => {
      authTiming.initialization = 'fresh';
      return Response.json({ route: request.url, label: env.label }, { status: 201 });
    };
    const middleware = async ({ next, authTiming }) => {
      const response = await next();
      response.headers.set('X-Measured', authTiming.initialization);
      return response;
    };
    let routes;
    routes = [
      { routePath: '/api/auth/:path*', mountPath: '/api/auth', method: '', middlewares: [], modules: [auth] },
      { routePath: '/api', mountPath: '/api', method: '', middlewares: [middleware], modules: [] },
    ];
    const worker = {
      async fetch(request, env, context) { return new Response('fallback:' + context.label, { status: 202 }); }
    };
    export { worker as default };
  `
  writeFileSync(join(directory, '_routes.json'), JSON.stringify({ version: 1, include: ['/api/auth/*'], exclude: [] }))
  const script = fileURLToPath(new URL('../scripts/package-pages-auth.mjs', import.meta.url))
  const packageWorker = () => spawnSync(process.execPath, [script, source, directory], { encoding: 'utf8' })

  writeFileSync(source, fixture.replace('middlewares: [], modules: [auth]', 'middlewares: [middleware], modules: [auth]'))
  assert.notEqual(packageWorker().status, 0)
  assert.throws(() => readFileSync(output), { code: 'ENOENT' })

  writeFileSync(source, fixture)
  const packaged = packageWorker()
  assert.equal(packaged.status, 0, packaged.stderr)
  const worker = (await import(pathToFileURL(output).href)).default
  const session = 'https://fixture.invalid/api/auth/get-session'
  const direct = await worker.fetch(new Request(session + '?disableRefresh=true'), { label: 'env' }, { label: 'context' })
  assert.equal(direct.status, 201)
  assert.equal(direct.headers.get('x-measured'), 'fresh')
  assert.deepEqual(await direct.json(), { route: session + '?disableRefresh=true', label: 'env' })

  for (const request of [new Request(session, { method: 'POST' }), new Request(session + '/'),
    new Request('https://fixture.invalid/api/auth/ok'), new Request('https://fixture.invalid/api/cell/status')]) {
    const response = await worker.fetch(request, { label: 'env' }, { label: 'context' })
    assert.equal(response.status, 202)
    assert.equal(await response.text(), 'fallback:context')
  }
})
