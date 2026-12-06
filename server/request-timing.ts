const routes = new Set([
  '/api/cell/drafts', '/api/cell/exchange', '/api/cell/library', '/api/cell/payments',
  '/api/cell/plugins', '/api/cell/start', '/api/cell/status', '/api/cell/tokens',
  '/api/documents', '/api/mcp',
])
const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'CONNECT', 'TRACE'])

export type AuthTiming = { initialization?: 'fresh' | 'reused' }

export function timingRoute(path: string) {
  const normalized = path.endsWith('/') ? path.slice(0, -1) : path
  if (normalized === '/api/auth' || normalized.startsWith('/api/auth/')) return '/api/auth/*'
  return routes.has(normalized) ? normalized : 'other'
}

export async function measureRequest(request: Request, next: () => Promise<Response>, authTiming?: AuthTiming) {
  const start = performance.now()
  let status: number | null = null
  try {
    const response = await next()
    status = response.status
    return response
  } finally {
    // Only fixed labels and numeric scalars reach the log.
    const elapsed = performance.now() - start
    const path = new URL(request.url).pathname
    const initialization = authTiming?.initialization
    console.log(JSON.stringify({
      event: 'kata.pages.request.v1',
      route: timingRoute(path),
      method: methods.has(request.method) ? request.method : 'OTHER',
      status,
      durationMs: Math.round(elapsed * 1000) / 1000,
      authInitialization: (initialization === 'fresh' || initialization === 'reused') &&
        request.method === 'GET' && path === '/api/auth/get-session' ? initialization : undefined,
    }))
  }
}
