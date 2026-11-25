import projectSeed from '../../project-kata.json'
import { prepareArchiveImport } from './cell-archive'
import { localSeedId } from './sync-documents'
import { searchEntries, toSearchEntry, type SearchEntry, type SearchQuery } from './document-search'
import { draftSchemas, estimateSchema, projectSchema, validate, type Candidates, type DraftType } from './validator'

export type DocumentRecord = {
  id: string
  type: string
  fields: Candidates
  createdAt: string
  updatedAt: string
}

const dbName = 'kata-local'
const storeName = 'documents'
const indexName = 'index_values'

export class MissingEstimateError extends Error {}

export function estimateReference(record: DocumentRecord) {
  return `doc:${record.id}`
}

export function matchEstimate(records: DocumentRecord[], hint?: string) {
  if (!hint) return undefined
  const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()
  const query = normalize(hint)
  const find = (term: string) => records.filter(record => record.type === estimateSchema.type_name &&
    [record.fields.건명, record.fields.거래처].some(value =>
      term && normalize(String(value ?? '')).includes(term)))
  const full = find(query)
  const shortened = query.replace(/\s+(?:견적서|견적)$/, '')
  const matches = full.length || shortened === query ? full : find(shortened)
  return matches.length === 1 ? matches[0] : undefined
}

function openDatabase(accountId?: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(accountId ? `${dbName}-account-${accountId}` : dbName, 2)
    request.onupgradeneeded = event => {
      const db = request.result
      const index = db.createObjectStore(indexName, { keyPath: 'id' })
      if (event.oldVersion === 0) {
        db.createObjectStore(storeName, { keyPath: 'id' })
        return
      }
      const records = request.transaction!.objectStore(storeName).openCursor()
      records.onsuccess = () => {
        const cursor = records.result
        if (!cursor) return
        index.put(toSearchEntry(cursor.value as DocumentRecord))
        cursor.continue()
      }
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

async function transaction<T>(
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => IDBRequest<T>,
  accountId?: string,
): Promise<T> {
  const database = await openDatabase(accountId)
  try {
    return await new Promise((resolve, reject) => {
      const tx = database.transaction([storeName, indexName], mode)
      const request = run(tx)
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error ?? request.error ?? new Error('IndexedDB transaction aborted'))
    })
  } finally {
    database.close()
  }
}

function writeRecord(tx: IDBTransaction, record: DocumentRecord, replace = false) {
  const entry = toSearchEntry(record)
  const store = tx.objectStore(storeName)
  const request = replace ? store.put(record) : store.add(record)
  tx.objectStore(indexName).put(entry)
  return request
}

export function getDocument(id: string, accountId?: string): Promise<DocumentRecord | undefined> {
  return transaction('readonly', tx => tx.objectStore(storeName).get(id), accountId)
}

export async function searchDocuments(query: SearchQuery, accountId?: string) {
  const entries: SearchEntry[] = await transaction('readonly', tx => tx.objectStore(indexName).getAll(), accountId)
  return searchEntries(entries, query)
}

export async function saveDocument(kind: DraftType, candidates: Candidates, accountId?: string): Promise<DocumentRecord> {
  const schema = draftSchemas[kind]
  if (validate(schema.fields, candidates).length) throw new Error('Invalid document')
  const fields = Object.fromEntries(schema.fields.filter(({ name }) => name in candidates)
    .map(({ name }) => [name, candidates[name]]))
  const now = new Date()
  const record: DocumentRecord = {
    id: `${now.getTime()}-${crypto.randomUUID()}`,
    type: schema.type_name,
    fields,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }
  if (kind === 'invoice') {
    const target = await transaction('readwrite', tx => {
      const lookup = tx.objectStore(storeName).get(String(fields.근거견적).slice('doc:'.length))
      lookup.onsuccess = () => {
        const estimate: DocumentRecord | undefined = lookup.result
        if (estimate?.type === estimateSchema.type_name) writeRecord(tx, record)
      }
      return lookup
    }, accountId)
    if (target?.type !== estimateSchema.type_name) throw new MissingEstimateError()
  } else {
    await transaction('readwrite', tx => writeRecord(tx, record), accountId)
  }
  return record
}

export async function seedProjectOverview(accountId?: string) {
  const { type, ...fields } = projectSeed
  if (type !== projectSchema.type_name || validate(projectSchema.fields, fields).length) return false
  const id = localSeedId
  await transaction('readwrite', tx => {
    const existing = tx.objectStore(storeName).getKey(id)
    existing.onsuccess = () => {
      if (existing.result !== undefined) return
      const now = new Date().toISOString()
      const record: DocumentRecord = { id, type, fields, createdAt: now, updatedAt: now }
      writeRecord(tx, record)
    }
    return existing
  }, accountId)
  return true
}

export async function listDocuments(accountId?: string): Promise<DocumentRecord[]> {
  const records: DocumentRecord[] = await transaction('readonly', tx => tx.objectStore(storeName).getAll(), accountId)
  return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function cacheDocuments(accountId: string, records: DocumentRecord[], replace = false) {
  const changed: DocumentRecord[] = []
  await transaction('readwrite', tx => {
    const keys = tx.objectStore(storeName).getAllKeys()
    keys.onsuccess = () => {
      const existing = new Set(keys.result)
      for (const record of records) {
        if (replace || !existing.has(record.id)) {
          writeRecord(tx, record, true)
          changed.push(record)
        }
      }
    }
    return keys
  }, accountId)
  return changed
}

export async function importCellArchive(text: string, accountId?: string) {
  const { ordered, failures, originalIds } = prepareArchiveImport(text)
  const inserted: DocumentRecord[] = []
  const mapped = new Map<string, string>()
  for (const { record, refs, row } of ordered) {
    const unresolved = refs.find(ref => !mapped.has(ref.to))
    if (unresolved) {
      failures.push({ row, id: record.id, reason: 'dependency', details: `${unresolved.field} → ${unresolved.to}` })
      continue
    }
    const fields = { ...record.fields }
    for (const { field, to } of refs) fields[field] = `doc:${mapped.get(to)}`
    try {
      const saved = await appendImportedDocument({ ...record, fields }, originalIds, accountId)
      inserted.push(saved)
      mapped.set(record.id, saved.id)
    } catch {
      failures.push({ row, id: record.id, reason: 'save' })
    }
  }
  return { inserted, failures: failures.sort((a, b) => a.row - b.row) }
}

async function appendImportedDocument(record: DocumentRecord, originalIds: Set<string>, accountId?: string) {
  let saved = record
  await transaction('readwrite', tx => {
    const store = tx.objectStore(storeName)
    const lookup = store.getKey(record.id)
    lookup.onsuccess = () => {
      if (lookup.result === undefined && record.id !== localSeedId) {
        writeRecord(tx, saved)
        return
      }
      // Look up replacement keys in the same write transaction as the insert.
      const allocate = () => {
        let id: string
        do { id = crypto.randomUUID() } while (originalIds.has(id))
        const candidate = store.getKey(id)
        candidate.onsuccess = () => {
          if (candidate.result !== undefined) allocate()
          else {
            saved = { ...record, id }
            writeRecord(tx, saved)
          }
        }
      }
      allocate()
    }
    return lookup
  }, accountId)
  return saved
}
