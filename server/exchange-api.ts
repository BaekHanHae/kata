import { createAuth } from './auth'
import { findCell, openCell, type CellEnv } from './cell-storage'
import { ExchangeSessionIssue, runExchangeSession } from './exchange-session'

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
const maxRequest = 650 * 1024

async function requestData(request: Request): Promise<Record<string, unknown>> {
  if (!request.body) throw new ExchangeSessionIssue('missing-input')
  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxRequest) {
        await reader.cancel()
        throw new ExchangeSessionIssue('file-too-large')
      }
      text += decoder.decode(value, { stream: true })
    }
    const data = JSON.parse(text + decoder.decode())
    if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error()
    return data
  } catch (error) {
    throw error instanceof ExchangeSessionIssue ? error : new ExchangeSessionIssue('invalid-input')
  } finally { reader.releaseLock() }
}

export async function exchangeApi({ request, env }: { request: Request; env: CellEnv }) {
  if (request.method !== 'POST') return json({ message: 'method-not-allowed' }, 405)
  const auth = createAuth(env)
  if (!auth) return json({ message: 'registry-unavailable' }, 503)
  if (request.headers.get('Origin') !== new URL(env.BETTER_AUTH_URL!).origin
    || !request.headers.get('Content-Type')?.startsWith('application/json')) return json({ message: 'invalid-origin' }, 403)
  try {
    const session = () => auth.api.getSession({ headers: request.headers, query: { disableRefresh: true } })
    const current = await session()
    if (!current) return json({ message: 'sign-in-required' }, 401)
    const user = current.user.id
    if (request.headers.get('X-Kata-User') !== user) return json({ message: 'account-changed' }, 409)
    const entry = await findCell(env, user)
    if (!entry) return json({ message: 'start-cell-first' }, 409)
    const data = await requestData(request)
    const cell = openCell(env, entry.cellDbId)
    return json(await runExchangeSession(env, user, cell, data, async () => {
      if ((await session())?.user.id !== user || (await findCell(env, user))?.cellDbId !== entry.cellDbId) {
        throw new ExchangeSessionIssue('session-changed')
      }
    }))
  } catch (error) {
    const code = error instanceof Error && /^[a-z][a-z0-9-]{1,60}$/.test(error.message) ? error.message : 'exchange-unavailable'
    return json({ message: code }, code === 'exchange-unavailable' ? 503 : 422)
  }
}
