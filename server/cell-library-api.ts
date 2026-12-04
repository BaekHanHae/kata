import { PackIssue, packByteLimit } from '../src/core/library-pack'
import { createAuth } from './auth'
import { applyCellLibraryPack, previewCellLibraryPack } from './cell-library'
import { findCell, openCell, type CellEnv } from './cell-storage'

const response = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })

async function readPackText(request: Request) {
  if (Number(request.headers.get('Content-Length')) > packByteLimit) throw new PackIssue('/', 'size')
  if (!request.body) return ''
  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return text + decoder.decode()
      size += value.byteLength
      if (size > packByteLimit) {
        await reader.cancel()
        throw new PackIssue('/', 'size')
      }
      text += decoder.decode(value, { stream: true })
    }
  } catch (error) {
    if (error instanceof TypeError) throw new PackIssue('/', 'utf8')
    throw error
  } finally {
    reader.releaseLock()
  }
}

export async function cellLibraryApi({ request, env }: { request: Request; env: CellEnv }) {
  if (request.method !== 'POST') return response({ message: 'Method not allowed' }, 405)
  const auth = createAuth(env)
  if (!auth) return response({ message: 'Authentication unavailable' }, 503)
  if (request.headers.get('Origin') !== new URL(env.BETTER_AUTH_URL!).origin) {
    return response({ message: 'Origin not allowed' }, 403)
  }
  try {
    const session = await auth.api.getSession({ headers: request.headers, query: { disableRefresh: true } })
    if (!session) return response({ message: 'Sign in required' }, 401)
    const userId = session.user.id
    if (request.headers.get('X-Kata-User') !== userId) return response({ message: 'Account changed' }, 409)
    const action = new URL(request.url).searchParams.get('action')
    if (action !== 'preview' && action !== 'apply') return response({ message: 'Invalid library action' }, 400)
    const confirmation = request.headers.get('X-Kata-Pack-Confirmation')
    if (action === 'apply' && !/^[a-f0-9]{64}$/.test(confirmation ?? '')) {
      return response({ message: 'Preview confirmation required' }, 400)
    }
    const entry = await findCell(env, userId)
    if (!entry) return response({ message: 'Start your cell first' }, 409)
    const text = await readPackText(request)
    const cell = openCell(env, entry.cellDbId)
    return response(action === 'preview' ? await previewCellLibraryPack(cell, text) :
      await applyCellLibraryPack(cell, text, confirmation!, userId))
  } catch (error) {
    if (error instanceof PackIssue) {
      const conflict = error.code.endsWith('-conflict') || error.code === 'stale-preview'
      return response({ issues: [{ path: error.path, code: error.code }] }, error.code === 'size' ? 413 : conflict ? 409 : 422)
    }
    console.error('Library import failed', error instanceof Error ? error.name : 'unknown')
    return response({ message: 'Cell unavailable. Try again later.' }, 503)
  }
}
