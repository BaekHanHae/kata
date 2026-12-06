import { createAuth, type AuthEnv } from '../../../server/auth'

const sessionAuthByEnv = new WeakMap<AuthEnv, NonNullable<ReturnType<typeof createAuth>>>()

function getSessionAuth(env: AuthEnv) {
  const existing = sessionAuthByEnv.get(env)
  if (existing) return existing

  const auth = createAuth(env, true)
  // Store initialized configuration only. Better Auth creates a request context
  // in handler() and still checks the signature and authoritative D1 session.
  if (auth) void auth.$context.then(() => { sessionAuthByEnv.set(env, auth) }, () => {})
  return auth
}

export async function onRequest({ request, env }: { request: Request; env: AuthEnv }) {
  const sessionRead = request.method === 'GET' && new URL(request.url).pathname === '/api/auth/get-session'
  const auth = sessionRead ? getSessionAuth(env) : createAuth(env)
  if (!auth) return Response.json({ message: 'Authentication is unavailable.' }, {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  })
  const response = await auth.handler(request)
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', 'no-store')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
