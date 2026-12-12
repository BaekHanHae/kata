import { InvalidCellArchiveError } from '../src/core/cell-archive'
import { syncBatchSize } from '../src/core/sync-documents'
import { restoreWhileExchangeLocked } from './exchange-session'
import { createAuth } from './auth'
import { cellHasInvoiceLookups, readDocumentLookups, pullDocuments, pullRevisions, pushDocuments, restoreDocuments } from './cell-documents'
import { findCell, openCell, initializeCell, startCell, type CellEnv } from './cell-storage'

const maxRequestLength = 3 * 1024 * 1024
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export function cellApi(route: 'status' | 'start' | 'documents') {
  return async ({ request, env }: { request: Request; env: CellEnv }) => {
    const method = request.method
    if (method !== 'GET' && method !== 'POST' || route === 'start' && method !== 'POST' || route === 'status' && method !== 'GET') {
      return json({ message: 'Method not allowed' }, 405)
    }
    try {
      const auth = createAuth(env)
      if (!auth) return json({ message: 'Authentication unavailable' }, 503)
      if (method === 'POST' && request.headers.get('Origin') !== new URL(env.BETTER_AUTH_URL!).origin) {
        return json({ message: 'Origin not allowed' }, 403)
      }
      const session = await auth.api.getSession({ headers: request.headers, query: { disableRefresh: true } })
      if (!session) return json({ message: 'Sign in required' }, 401)
      const userId = session.user.id
      const expectedUser = request.headers.get('X-Kata-User')
      if (expectedUser !== null && expectedUser !== userId) return json({ message: 'Account changed' }, 409)

      if (route === 'start') return json({ exists: true, created: await startCell(env, userId) })
      const entry = await findCell(env, userId)
      if (route === 'status') return json({ exists: !!entry })
      if (!entry) return json({ message: 'Start your cell first' }, 409)
      const database = openCell(env, entry.cellDbId)
      await initializeCell(database)
      if (method === 'GET') {
        const query = new URL(request.url).searchParams
        const lookup = query.get('lookup')
        if (lookup !== null) {
          if (lookup !== '*' && !/^[a-zA-Z0-9_-]{1,128}$/.test(lookup)) return json({ message: 'Invalid document ID' }, 400)
          return json({ lookups: await readDocumentLookups(database, lookup === '*' ? undefined : lookup) })
        }
        const history = query.get('history')
        if (history !== null) {
          if (!/^[a-zA-Z0-9_-]{1,128}$/.test(history)) return json({ message: 'Invalid document ID' }, 400)
          return json({ documents: await pullRevisions(database, history) })
        }
        if (query.get('archive') === '1') {
          const documents = await pullDocuments(database)
          const records = new Map([...documents, ...await pullRevisions(database)].map(record => [record.id, record]))
          return json({ documents: [...records.values()] })
        }
        return json({ documents: await pullDocuments(database), invoiceLookups: await cellHasInvoiceLookups(database) })
      }

      if (Number(request.headers.get('Content-Length')) > maxRequestLength) return json({ message: 'Request too large' }, 413)
      const raw = await request.text()
      if (raw.length > maxRequestLength) return json({ message: 'Request too large' }, 413)
      if (new URL(request.url).searchParams.get('archive') === '1') {
        try { return json(await restoreWhileExchangeLocked(env.ACCOUNTS_DB!, userId, () => restoreDocuments(database, raw))) }
        catch (error) {
          if (error instanceof InvalidCellArchiveError) return json({ message: 'Invalid cell archive' }, 400)
          throw error
        }
      }
      let input: { documents?: unknown } | null
      try { input = JSON.parse(raw) } catch { return json({ message: 'Invalid JSON' }, 400) }
      if (!Array.isArray(input?.documents) || input.documents.length > syncBatchSize) {
        return json({ message: `Send up to ${syncBatchSize} documents` }, 400)
      }
      return json({ results: await pushDocuments(database, input.documents) })
    } catch (error) {
      console.error('Cell operation failed', route, error instanceof Error ? error.name : 'unknown')
      return json({ message: 'Cell unavailable. Try again later.' }, 503)
    }
  }
}
