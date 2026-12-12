import type { LookupValues } from './document-lookups'
import { useCallback, useEffect, useRef, useState } from 'react'
import { cacheDocuments, confirmRevisions, listBaseDocuments, listDocuments, pendingRevisions, type DocumentRecord } from './store'
import { canonicalFields, dependencyOrder, localSeedId, syncBatchSize, type CloudDocument, type PushResult } from './sync-documents'
import { revisionType } from './revision'

type Report = { inserted: number; downloaded: number; conflicts: number; rejected: number }
type SyncState = {
  invoiceLookups?: boolean
  exists?: boolean
  count?: number
  busy: boolean
  failed?: boolean
  report?: Report
}

const toCloud = ({ id, type, fields, createdAt, updatedAt, review, typeVersion }: DocumentRecord): CloudDocument =>
  ({ id, type, fields, created_at: createdAt, updated_at: updatedAt, review, typeVersion })
const toLocal = ({ id, type, fields, created_at, updated_at, review, typeVersion }: CloudDocument): DocumentRecord =>
  ({ id, type, fields, createdAt: created_at, updatedAt: updated_at, review, typeVersion })
const syncable = (records: DocumentRecord[]) => records.filter(record => record.id !== localSeedId)

async function request<T>(userId: string, signal: AbortSignal, path: string, body?: object): Promise<T> {
  const response = await fetch(path, {
    signal,
    cache: 'no-store',
    method: body ? 'POST' : 'GET',
    headers: { 'X-Kata-User': userId, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) throw new Error('Cell request failed')
  return response.json()
}

export function useCellSync(userId: string | undefined, onDocuments: (records: DocumentRecord[]) => void) {
  const [state, setState] = useState<SyncState>({ busy: false })
  const controller = useRef<AbortController>(null)
  const queue = useRef<Promise<boolean | void>>(Promise.resolve())
  const queued = useRef(0)

  const run = useCallback((start = false, transfer = false) => {
    const signal = controller.current?.signal
    if (!userId || !signal || signal.aborted) return
    if (!start && !transfer && queued.current > 1) return
    queued.current += 1
    queue.current = queue.current.then(async () => {
      if (signal.aborted) return false
      setState(current => ({ ...current, busy: true, failed: false }))
      try {
        const call = <T,>(path: string, body?: object) => request<T>(userId, signal, path, body)
        const status = await call<{ exists: boolean }>('/api/cell/status')
        let exists = status.exists
        if (!exists) {
          const guest = syncable(await listBaseDocuments())
          const own = syncable(await listBaseDocuments(userId))
          const count = new Set([...guest, ...own].map(record => record.id)).size
          if (!start) {
            setState({ exists: false, count, busy: false })
            return true
          }
        }
        if (start) {
          signal.throwIfAborted()
          onDocuments(await cacheDocuments(userId, syncable(await listDocuments())))
        }
        if (!exists) {
          exists = (await call<{ exists: boolean }>('/api/cell/start', {})).exists
        }
        setState(current => ({ ...current, exists }))
        const pull = async () => {
          const result = await call<{ documents: CloudDocument[]; invoiceLookups?: boolean }>(
            transfer ? '/api/documents?archive=1' : '/api/documents')
          if (!signal.aborted && result.invoiceLookups !== undefined) {
            setState(current => ({ ...current, invoiceLookups: result.invoiceLookups }))
          }
          return result.documents.map(toLocal)
        }
        const remote = await pull()
        signal.throwIfAborted()
        const downloaded = await cacheDocuments(userId, remote)
        onDocuments(downloaded)
        const indexed = new Map(remote.map(record => [record.id, canonicalFields(record)]))
        const revisions = await pendingRevisions(userId)
        const pending = dependencyOrder(syncable([...await listBaseDocuments(userId), ...revisions])
          .filter(record => indexed.get(record.id) !== canonicalFields(toLocal(toCloud(record)))))
        const results: PushResult[] = []
        for (let i = 0; i < pending.length; i += syncBatchSize) {
          const batch = pending.slice(i, i + syncBatchSize).map(toCloud)
          results.push(...(await call<{ results: PushResult[] }>('/api/documents', { documents: batch })).results)
        }
        const conflicts = new Set(results.filter(result => result.status === 'conflict').map(result => result.id))
        const accepted = new Set(results.filter(result => result.status === 'inserted' || result.status === 'skipped').map(result => result.id))
        const confirmed = revisions.filter(record => accepted.has(record.id)
          || indexed.get(record.id) === canonicalFields(toLocal(toCloud(record))))
        await confirmRevisions(confirmed, userId)
        onDocuments(confirmed)
        if (accepted.size) onDocuments(pending.filter(record => accepted.has(record.id)))
        if (conflicts.size) {
          const serverVersions = (await pull()).filter(record => conflicts.has(record.id))
          signal.throwIfAborted()
          onDocuments(await cacheDocuments(userId, serverVersions, true))
        }
        signal.throwIfAborted()
        const count = (status: PushResult['status']) => results.filter(result => result.status === status).length
        setState(current => ({ exists, busy: false, report: {
          inserted: count('inserted'), downloaded: downloaded.length,
          conflicts: count('conflict') + (current.report?.conflicts ?? 0), rejected: count('rejected'),
        } }))
        return true
      } catch {
        if (!signal.aborted) setState(current => ({ ...current, failed: true, busy: false }))
        return false
      }
    }).finally(() => { queued.current -= 1 })
    return queue.current
  }, [userId, onDocuments])

  useEffect(() => {
    if (!userId) return
    const lifetime = new AbortController()
    controller.current = lifetime
    const reconnect = () => run()
    run()
    window.addEventListener('online', reconnect)
    return () => {
      lifetime.abort()
      window.removeEventListener('online', reconnect)
    }
  }, [run, userId])

  async function restoreArchive(text: string) {
    const lifetime = controller.current
    if (!userId || !lifetime || !state.exists) return undefined
    const response = await fetch('/api/documents?archive=1', {
      method: 'POST', signal: lifetime.signal, headers: { 'X-Kata-User': userId, 'Content-Type': 'application/json' },
      body: text,
    })
    if (!response.ok) return false
    return (await response.json() as { verified: boolean }).verified
  }
  return { state, start: () => run(true), sync: () => run(), refreshForTransfer: () => run(false, true), restoreArchive }
}

export async function fetchRevisionHistory(id: string, userId: string, signal: AbortSignal) {
  const path = `/api/documents?history=${encodeURIComponent(id)}`
  const result = await request<{ documents: CloudDocument[] }>(userId, signal, path)
  signal.throwIfAborted()
  await cacheDocuments(userId, result.documents.filter(doc => doc.type === revisionType).map(toLocal))
}

export async function fetchDocumentLookups(id: string, userId: string, signal: AbortSignal) {
  return (await request<{ lookups: Record<string, LookupValues> }>(
    userId, signal, `/api/documents?lookup=${encodeURIComponent(id)}`)).lookups
}
