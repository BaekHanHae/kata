// Pipe Wrangler's JSON stdout here. Save only this program's stdout.
import { createInterface } from 'node:readline'
import { timingRoute } from '../server/request-timing'

const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'CONNECT', 'TRACE'])
const outcomes = new Set(['ok', 'exception', 'exceededCpu', 'exceededMemory', 'canceled', 'unknown', 'internalError'])
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
function route(value: unknown) {
  try { return typeof value === 'string' ? timingRoute(new URL(value, 'https://fixture.invalid').pathname) : 'other' }
  catch { return 'other' }
}
function emit(raw: string) {
  try {
    const trace = JSON.parse(raw)
    if (!trace?.event?.request) return
    const app = (trace.logs ?? []).flatMap((entry: { message?: unknown[] }) => entry.message ?? []).map((line: unknown) => {
      if (typeof line !== 'string' || !line.startsWith('{"event":"kata.pages.request.v1",')) return
      try { return JSON.parse(line) } catch { return }
    }).filter(Boolean)
    const request = trace.event.request
    const status = number(trace.event.response?.status ?? app[0]?.status)
    const safeRoute = app[0] ? route(app[0].route) : route(request.url)
    const initialization = app[0]?.authInitialization
    console.log(JSON.stringify({
      route: safeRoute, method: methods.has(request.method) ? request.method : 'OTHER',
      status: status !== null && Number.isInteger(status) && status >= 100 && status < 600 ? status : null,
      outcome: outcomes.has(trace.outcome) ? trace.outcome : 'unknown',
      appLogs: app.length, elapsedMs: number(app[0]?.durationMs),
      cpuMs: number(trace.cpuTimeMs ?? trace.cpuTime),
      wallMs: number(trace.wallTimeMs ?? trace.wallTime),
      authInitialization: safeRoute === '/api/auth/*' && request.method === 'GET' &&
        (initialization === 'fresh' || initialization === 'reused') ? initialization : null,
    }))
  } catch { /* Never print raw events or parsing errors. */ }
}

let frame = ''
for await (const line of createInterface({ input: process.stdin })) {
  if (line.startsWith('{')) frame = line
  else if (frame) frame += '\n' + line
  if (frame.length > 1024 * 1024) frame = ''
  if (frame.endsWith('\n}') || (line.startsWith('{') && line.endsWith('}'))) {
    emit(frame)
    frame = ''
  }
}
