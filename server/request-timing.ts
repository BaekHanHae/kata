import { AsyncLocalStorage } from 'node:async_hooks'

const routes = new Set([
  '/api/cell/drafts', '/api/cell/exchange', '/api/cell/library', '/api/cell/payments',
  '/api/cell/plugins', '/api/cell/start', '/api/cell/status', '/api/cell/tokens',
  '/api/documents', '/api/mcp',
])
const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'CONNECT', 'TRACE'])

export type AuthTiming = { initialization?: 'fresh' | 'reused' }
type CodecError = 'codec_authorization' | 'codec_validation' | 'codec_storage' | 'codec_conversion'
type RequestStats = { queries: number; codecError?: CodecError; databaseFailed?: boolean }
const requests = new AsyncLocalStorage<RequestStats>()

export function timingRoute(path: string) {
  const normalized = path.endsWith('/') ? path.slice(0, -1) : path
  if (normalized === '/api/app/v1' || normalized.startsWith('/api/app/v1/')) return '/api/app/v1/*'
  if (normalized === '/api/auth' || normalized.startsWith('/api/auth/')) return '/api/auth/*'
  return routes.has(normalized) ? normalized : 'other'
}

export async function measureD1<T>(statements: number, execute: () => Promise<T> | T): Promise<T> {
  const current = requests.getStore()
  if (current) current.queries += statements
  try {
    return await execute()
  } catch (error) {
    if (current) current.databaseFailed = true
    throw error
  }
}

export function recordCodecError(kind: CodecError) {
  const current = requests.getStore()
  if (current) current.codecError = kind
}

export function measureRequest(request: Request, next: () => Promise<Response>) {
  const start = performance.now()
  const ts = new Date().toISOString()
  const current: RequestStats = { queries: 0 }
  return requests.run(current, async () => {
    let status = 500
    try {
      const response = await next()
      status = response.status
      return response
    } catch {
      // A thrown message or stack could contain request data. Keep it out of runtime exception logs.
      return Response.json({ message: 'Service unavailable.' }, { status, headers: { 'Cache-Control': 'no-store' } })
    } finally {
      const error = current.codecError ?? (status >= 500 ? current.databaseFailed ? 'database' : 'internal'
        : status >= 400 ? 'client' : undefined)
      // Use the platform default for retention (real-time tail on Pages), with no separate long-term storage.
      console.log(JSON.stringify({
        ts,
        method: methods.has(request.method) ? request.method : 'OTHER',
        route: timingRoute(new URL(request.url).pathname),
        status,
        duration_ms: Math.round((performance.now() - start) * 1000) / 1000,
        db_query_count: current.queries,
        error_kind: error,
      }))
    }
  })
}
