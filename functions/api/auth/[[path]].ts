import { createAuth, type AuthEnv } from '../../../server/auth'

export async function onRequest({ request, env }: { request: Request; env: AuthEnv }) {
  const sessionRead = request.method === 'GET' && new URL(request.url).pathname === '/api/auth/get-session'
  const auth = createAuth(env, sessionRead)
  if (!auth) return Response.json({ message: 'Authentication is unavailable.' }, {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  })
  const response = await auth.handler(request)
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', 'no-store')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
