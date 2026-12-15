import { recordCodecError } from './request-timing'
import { activatePlugin, deactivatePlugin, issuePluginCredential, listPluginAttempts, listPlugins,
  PluginStoreError, registerPlugin } from './cell-plugins'
import { readCellPayments, saveCellPayment } from './invoice-payments'
import { createAuth } from './auth'
import { isRecord } from './cell-documents'
import { confirmCodecRevision, confirmDraft, discardDraft, listDrafts, listImportFailures } from './cell-drafts'
import { findCell, openCell, initializeCell, type CellEnv } from './cell-storage'
import { apps } from '../src/core/app-scope'
import { createCellToken, listCellTokens, revokeCellToken } from './cell-tokens'

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export function cellManagementApi(resource: 'tokens' | 'drafts' | 'plugins' | 'payments') {
  return async ({ request, env }: { request: Request; env: CellEnv }) => {
    const { method } = request
    if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') {
      return reply({ message: 'Method not allowed' }, 405)
    }
    try {
      const auth = createAuth(env)
      if (!auth) return reply({ message: 'Authentication unavailable' }, 503)
      if (method !== 'GET' && request.headers.get('Origin') !== new URL(env.BETTER_AUTH_URL!).origin) {
        return reply({ message: 'Origin not allowed' }, 403)
      }
      const session = await auth.api.getSession({ headers: request.headers, query: { disableRefresh: true } })
      if (!session) return reply({ message: 'Sign in required' }, 401)
      const userId = session.user.id
      const expectedUser = request.headers.get('X-Kata-User')
      if (expectedUser !== null && expectedUser !== userId) return reply({ message: 'Account changed' }, 409)
      const entry = await findCell(env, userId)
      if (!entry) return reply({ message: 'Start your cell first' }, 409)
      const raw = method === 'GET' ? '' : await request.text()
      if (raw.length > 128 * 1024) return reply({ message: 'Request too large' }, 413)
      let data: unknown
      try { data = raw ? JSON.parse(raw) : {} } catch { return reply({ message: 'Invalid JSON' }, 400) }
      if (!isRecord(data)) return reply({ message: 'Expected an object' }, 400)
      if (resource === 'payments') {
        const cell = openCell(env, entry.cellDbId)
        await initializeCell(cell)
        if (method === 'GET') {
          const invoice = new URL(request.url).searchParams.get('invoice') ?? ''
          if (!/^[\w-]{1,128}$/.test(invoice)) return reply({ message: 'invalid-invoice' }, 400)
          return reply(await readCellPayments(cell, invoice))
        }
        if (method !== 'POST') return reply({ message: 'Method not allowed' }, 405)
        try { return reply(await saveCellPayment(cell, data, userId)) }
        catch (error) {
          if (error instanceof Error && /^(invalid-payment|invoice-not-found|cancelled-invoice|unconfirmed-invoice|invoice-overpaid|payment-id-conflict|payment-concurrent-write)$/.test(error.message)) {
            return reply({ message: error.message }, 422)
          }
          throw error
        }
      }
      if (resource === 'plugins') {
        const cell = openCell(env, entry.cellDbId)
        await initializeCell(cell)
        if (method === 'GET') {
          const query = new URL(request.url).searchParams
          const after = query.get('after') ?? ''
          const history = query.get('history')
          if (after.length > 36) return reply({ message: 'Invalid cursor' }, 400)
          return reply(history ? await listPluginAttempts(cell, history, after) : await listPlugins(cell, after))
        }
        if (method === 'DELETE' && typeof data.id === 'string') {
          return reply({ registration: await deactivatePlugin(cell, userId, data.id) })
        }
        if (method === 'POST') {
          if (data.action === 'register') {
            return reply({ registration: await registerPlugin(cell, userId, data.manifest, data.releaseHash, data.requestedConnections, data.descriptor) })
          }
          if (typeof data.id === 'string' && data.action === 'activate') {
            return reply({ registration: await activatePlugin(cell, userId, data.id, data.checks) })
          }
          if (typeof data.id === 'string' && data.action === 'credential') {
            return reply({ credential: await issuePluginCredential(cell, userId, data.id) })
          }
        }
        return reply({ message: 'Invalid store action' }, 400)
      }
      if (resource === 'tokens') {
        if (method === 'GET') return reply({ tokens: await listCellTokens(env, userId) })
        if (method === 'POST') {
          const name = typeof data.name === 'string' ? data.name.trim() : ''
          if (!name || [...name].length > 80 || /[\u0000-\u001f\u007f]/.test(name)) {
            return reply({ message: 'Enter a token name of 1–80 characters' }, 400)
          }
          if (data.appId !== undefined && (typeof data.appId !== 'string' || !apps.has(data.appId))) return reply({ message: 'Unknown app' }, 400)
          return reply({ token: await createCellToken(env, userId, name, data.appId) }, 201)
        }
      }
      if (resource === 'drafts' && method === 'POST' && data.action === 'confirm-codec-revision') {
        const db = openCell(env, entry.cellDbId)
        await initializeCell(db)
        const result = await confirmCodecRevision(db, userId, data)
        if (result.outcome !== 'confirmed') recordCodecError('codec_validation')
        return result.outcome === 'confirmed' ? reply({ document: result.document }) : reply({ message: result.reason }, 422)
      }
      const { id } = data
      if (resource === 'drafts' && method === 'GET') {
        const db = openCell(env, entry.cellDbId)
        await initializeCell(db)
        return reply({ drafts: await listDrafts(db), failures: await listImportFailures(db) })
      }
      if (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(
        resource === 'drafts' && id.startsWith('codec-') ? id.slice(6) : id)) {
        return reply({ message: 'Invalid ID' }, 400)
      }
      if (resource === 'tokens') {
        return await revokeCellToken(env, userId, id) ? reply({ revoked: true }) : reply({ message: 'Active token not found' }, 404)
      }
      const db = openCell(env, entry.cellDbId)
      await initializeCell(db)
      if (method === 'DELETE') {
        return await discardDraft(db, id) ? reply({ discarded: true }) : reply({ message: 'Draft not found' }, 404)
      }
      const { version, individual = [], selected = [], evidence, reentered } = data
      if (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version) || !Array.isArray(individual)
        || individual.some(key => typeof key !== 'string') || !Array.isArray(selected) || selected.some(key => typeof key !== 'string')) return reply({ message: 'Invalid review' }, 400)
      const result = await confirmDraft(db, id, userId, version, selected, individual, evidence, reentered)
      if (result.outcome === 'missing') return reply({ message: 'Draft not found' }, 404)
      if (result.outcome === 'invalid') return reply({
        message: result.reason, ...('issues' in result ? { issues: result.issues } : {}),
      }, 422)
      return reply({ document: result.document })
    } catch (error) {
      if (error instanceof PluginStoreError) return reply({ message: error.message }, 422)
      return reply({ message: 'Cell unavailable. Try again later.' }, 503)
    }
  }
}
