import { createAuth, type AuthEnv } from '../../../server/auth'
import type { AuthTiming } from '../../../server/request-timing'

const sessionAuthByEnv = new WeakMap<AuthEnv, NonNullable<ReturnType<typeof createAuth>>>()

function getSessionAuth(env: AuthEnv, timing?: AuthTiming) {
  const existing = sessionAuthByEnv.get(env)
  if (existing) {
    if (timing) timing.initialization = 'reused'
    return existing
  }

  const auth = createAuth(env, true)
  // Store initialized configuration only. Better Auth creates a request context
  // in handler() and still checks the signature and authoritative D1 session.
  if (auth) {
    if (timing) timing.initialization = 'fresh'
    void auth.$context.then(() => { sessionAuthByEnv.set(env, auth) }, () => {})
  }
  return auth
}

export async function onRequest({ request, env, authTiming }: { request: Request; env: AuthEnv; authTiming?: AuthTiming }) {
  const sessionRead = request.method === 'GET' && new URL(request.url).pathname === '/api/auth/get-session'
  const auth = sessionRead ? getSessionAuth(env, authTiming) : createAuth(env)
  if (!auth) return Response.json({ message: 'Authentication is unavailable.' }, {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  })
  const response = await auth.handler(request)
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', 'no-store')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
