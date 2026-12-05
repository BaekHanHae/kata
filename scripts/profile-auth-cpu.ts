import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { router } from 'better-auth/api'
import { createAuth, type AuthEnv } from '../server/auth'
import { measureRequest } from '../server/request-timing'
import { onRequest } from '../functions/api/auth/[[path]]'

const measurements = new Map<string, number[]>()
function record(key: string, value: number) {
  if (!measurements.has(key)) measurements.set(key, [])
  measurements.get(key)!.push(value)
}
const ms = (start: NodeJS.CpuUsage) => {
  const { user, system } = process.cpuUsage(start)
  return (user + system) / 1000
}

const db = new DatabaseSync(':memory:')
db.exec(readFileSync(new URL('../migrations/accounts/0000_accounts.sql', import.meta.url), 'utf8'))
const now = Date.now()
const origin = 'https://cpu-fixture.invalid'
const secret = crypto.randomUUID() + crypto.randomUUID()
const token = crypto.randomUUID()
db.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
  .run('fixture', 'Fixture', 'fixture@invalid.example', now, now)
db.prepare('INSERT INTO session (id,expires_at,token,created_at,updated_at,user_id) VALUES (?,?,?,?,?,?)')
  .run('fixture-session', now + 600000, token, now, now, 'fixture')

let queries: { category: string; cpu: number; wall: number }[] = []
const env: AuthEnv = {
  BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: secret,
  ACCOUNTS_DB: {
    prepare(sql: string) {
      function run(operation: 'raw' | 'all' | 'first' | 'run', values: unknown[]) {
        const cpu = process.cpuUsage(), start = performance.now()
        try {
          const statement = db.prepare(sql)
          const params = values as Parameters<typeof statement.all>
          if (operation === 'raw') { statement.setReturnArrays(true); return statement.all(...params) }
          if (operation === 'first') return statement.get(...params) ?? null
          if (operation === 'all') return { success: true, results: statement.all(...params) }
          return { success: true, meta: { changes: Number(statement.run(...params).changes) } }
        } finally {
          queries.push({ category: sql.includes('rate_limit') ? 'rate limit' : 'session', cpu: ms(cpu), wall: performance.now() - start })
        }
      }
      return { bind(...values: unknown[]) { return {
        first: async () => run('first', values), raw: async () => run('raw', values), all: async () => run('all', values), run: async () => run('run', values),
      } } }
    },
  } as AuthEnv['ACCOUNTS_DB'],
}
const signature = createHmac('sha256', secret).update(token).digest('base64')
const headers = new Headers({ Cookie: '__Secure-better-auth.session_token=' + encodeURIComponent(token + '.' + signature) })
const originalLog = console.log
const verify = crypto.subtle.verify
const importKey = crypto.subtle.importKey
let cryptoCost = 0
let cryptoCalls = 0
crypto.subtle.verify = async (...args) => {
  const cpu = process.cpuUsage()
  try { return await verify.apply(crypto.subtle, args) }
  finally { cryptoCost += ms(cpu); cryptoCalls++ }
}
crypto.subtle.importKey = (async (...args: Parameters<typeof importKey>) => {
  const cpu = process.cpuUsage()
  try { return await importKey.apply(crypto.subtle, args) }
  finally { if (args[2] === 'HMAC' || typeof args[2] === 'object' && args[2].name === 'HMAC') cryptoCost += ms(cpu) }
}) as typeof importKey

try {
  console.log = () => {} // suppress fixture request logs, retaining middleware serialization
  for (const signed of process.argv.includes('--anonymous-first') ? [false, true] : [true, false]) {
    const prefix = signed ? 'signed' : 'anonymous'
    const request = () => new Request(origin + '/api/auth/get-session', {
      headers: signed ? new Headers([...headers, ['cf-connecting-ip', '192.0.2.1']]) : { 'cf-connecting-ip': '192.0.2.2' },
    })
    for (let i = -8; i < 30; i++) {
      queries = []
      cryptoCost = cryptoCalls = 0
      const whole = process.cpuUsage()
      let routeCpu = 0
      const req = request()
      const response = await measureRequest(req, async () => {
        const route = process.cpuUsage()
        try { return await onRequest({ request: req, env }) }
        finally { routeCpu = ms(route) }
      })
      const full = ms(whole)
      const value = await response.json()
      assert.equal(value?.user?.id ?? null, signed ? 'fixture' : null)
      assert.equal(response.status, 200)
      const dbCpu = queries.reduce((s, q) => s + q.cpu, 0)
      if (i === -8) {
        record(prefix + ' first request CPU', full)
        record(prefix + ' first middleware + request CPU', Math.max(0, full - routeCpu))
        record(prefix + ' first D1 CPU (SQLite)', dbCpu)
        record(prefix + ' first D1 operations', queries.length)
        record(prefix + ' first HMAC/verification CPU window', cryptoCost)
        record(prefix + ' first route CPU outside measured D1/crypto windows', Math.max(0, routeCpu - dbCpu - cryptoCost))
      }
      if (i < 0) continue
      for (const [label, value] of Object.entries({
        'actual full CPU': full, 'middleware + request CPU': Math.max(0, full - routeCpu), 'route CPU': routeCpu,
        'D1 operations': queries.length, 'D1 CPU (SQLite)': dbCpu,
        'D1 wall (SQLite)': queries.reduce((s, q) => s + q.wall, 0),
        'rate-limit D1 operations': queries.filter(q => q.category === 'rate limit').length,
        'signature verify calls': cryptoCalls, 'HMAC/verification CPU window': cryptoCost,
        'route CPU outside measured D1/crypto windows': Math.max(0, routeCpu - dbCpu - cryptoCost),
      })) record(prefix + ' ' + label, value)

      // Same configuration as the HTTP handler, timed separately for factory/context and router execution.
      const init = process.cpuUsage()
      const auth = createAuth(env, true)!
      const context = await auth.$context
      const initCpu = ms(init)
      const handler = process.cpuUsage()
      const handled = await auth.handler(request())
      const handlerCpu = ms(handler)
      assert.equal(handled.status, 200)
      record(prefix + ' Better Auth factory/context CPU', initCpu)
      record(prefix + ' Better Auth HTTP handler CPU', handlerCpu)
      const routerCpu = process.cpuUsage()
      router(context, auth.options)
      record(prefix + ' Better Auth router construction CPU', ms(routerCpu))
    }
  }
} finally {
  console.log = originalLog
  crypto.subtle.verify = verify
  crypto.subtle.importKey = importKey
  db.close()
}

const percentile = (a: number[], p: number) => a.slice().sort((a, b) => a - b)[Math.ceil(a.length * p) - 1].toFixed(3)
for (const [label, samples] of measurements) console.log([label, samples.length, percentile(samples, .5), percentile(samples, .95)].join('\t'))
