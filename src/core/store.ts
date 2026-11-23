import { validate, workOrderSchema, type Candidates } from './validator'

export type WorkOrderRecord = {
  id: string
  type: '작업지시'
  fields: Candidates
  createdAt: string
  updatedAt: string
}

const dbName = 'kata-local'
const storeName = 'documents'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'id' })
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

async function transaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const tx = database.transaction(storeName, mode)
      const request = run(tx.objectStore(storeName))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error ?? request.error ?? new Error('IndexedDB transaction aborted'))
    })
  } finally {
    database.close()
  }
}

export async function saveWorkOrder(fields: Candidates): Promise<WorkOrderRecord> {
  if (validate(workOrderSchema.fields, fields).length) throw new Error('Invalid work order')
  const now = new Date()
  const record: WorkOrderRecord = {
    id: `${now.getTime()}-${crypto.randomUUID()}`,
    type: '작업지시',
    fields,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }
  await transaction('readwrite', store => store.add(record))
  return record
}

export async function listWorkOrders(): Promise<WorkOrderRecord[]> {
  const records: WorkOrderRecord[] = await transaction('readonly', store => store.getAll())
  return records.filter(record => record.type === '작업지시')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
