import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { onRequest } from '../functions/api/_middleware'
import { timingRoute } from '../server/request-timing'
import { observedAccountsDb } from '../server/accounts-d1'
import { openCell } from '../server/cell-storage'
import type { AnyD1Database } from 'drizzle-orm/d1'

test('API timing middleware logs one sanitized event and protects the exception response', async t => {
  const spy = t.mock.method(console, 'log', () => {})
  const request = new Request('https://fixture.invalid/api/auth/user-private?token=private', {
    method: 'PRIVATE', headers: { Authorization: 'Bearer private' },
  })
  const response = new Response('private body', { status: 409, headers: { 'Set-Cookie': 'session=private' } })
  let calls = 0
  assert.strictEqual(await onRequest({ request, next: async () => { calls++; return response } }), response)
  assert.equal(await response.text(), 'private body')
  const failure = await onRequest({ request, next: async () => { calls++; throw new Error('private exception') } })
  assert.equal(failure.status, 500)
  assert.equal(failure.headers.get('Cache-Control'), 'no-store')
  assert.doesNotMatch(await failure.text(), /private/)
  assert.equal(calls, 2)
  assert.equal(spy.mock.calls.length, 2)
  for (const [i, call] of spy.mock.calls.entries()) {
    assert.equal(call.arguments.length, 1)
    const entry = JSON.parse(call.arguments[0] as string)
    assert.deepEqual(Object.keys(entry), ['ts', 'method', 'route', 'status', 'duration_ms', 'db_query_count', 'error_kind'])
    assert.equal(new Date(entry.ts).toISOString(), entry.ts)
    assert.equal(entry.db_query_count, 0)
    assert.equal(entry.error_kind, ['client', 'internal'][i])
    assert.equal(entry.route, '/api/auth/*')
    assert.equal(entry.method, 'OTHER')
    assert.equal(entry.status, [409, 500][i])
    assert.ok(Number.isFinite(entry.duration_ms) && entry.duration_ms >= 0)
    assert.doesNotMatch(call.arguments[0] as string, /private/)
  }
})

test('request counters isolate concurrent account and cell SQL and never leak adapter failures', async t => {
  const spy = t.mock.method(console, 'log', () => {})
  class Statement {
    constructor(readonly bound: boolean = false) {}
    bind() { return new Statement(true) }
    async first() { assert.ok(this.bound); return null }
  }
  const db = observedAccountsDb({
    prepare: () => new Statement(),
    async batch(statements: Statement[]) {
      assert.ok(statements.every(statement => statement instanceof Statement && statement.bound))
      return statements.map(() => ({ success: true }))
    },
  } as unknown as AnyD1Database)
  const cell = openCell({ LOCAL_CELLS_DB: {
    prepare() { return { bind() { return this } } },
    async batch() { throw new Error('private database error with values and an email') },
  } }, 'local_' + 'f'.repeat(48))

  let unblock!: () => void
  const barrier = new Promise<void>(resolve => { unblock = resolve })
  const first = onRequest({
    request: new Request('https://fixture.invalid/api/auth/get-session?private=value'),
    next: async () => {
      const stmt = db.prepare('SELECT private').bind()
      await stmt.first()
      await barrier
      await db.batch([stmt, stmt])
      return Response.json(null)
    },
  })
  const second = await onRequest({
    request: new Request('https://fixture.invalid/api/documents?private=value'),
    next: async () => {
      try { await cell.rows('SELECT private') }
      catch { return new Response(null, { status: 503 }) }
      throw new Error('The failing adapter should reject')
    },
  })
  assert.equal(second.status, 503)
  unblock()
  await first
  assert.equal(spy.mock.calls.length, 2)
  const lines = spy.mock.calls.map(call => call.arguments[0] as string)
  assert.deepEqual(lines.map(line => {
    const { route, db_query_count, error_kind } = JSON.parse(line)
    return [route, db_query_count, error_kind]
  }), [['/api/documents', 1, 'database'], ['/api/auth/*', 3, undefined]])
  assert.doesNotMatch(lines.join(' '), /private|fixture\.invalid|authInitialization/)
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
