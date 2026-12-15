import { measureD1 } from './request-timing'
import { observedAccountsDb } from './accounts-d1'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { initializeCell } from './cell-migrations'
export { initializeCell }
import { cells } from './accounts-schema'
import type { AuthEnv } from './auth'

type Statement = { sql: string; params?: string[] }
type QueryResult = { success: boolean; results?: Record<string, unknown>[]; meta?: { changes?: number } }
type LocalStatement = { bind(...values: string[]): LocalStatement }
type LocalD1 = {
  prepare(sql: string): LocalStatement
  batch(statements: LocalStatement[]): Promise<QueryResult[]>
}

export type CellEnv = AuthEnv & {
  LOCAL_CELLS_DB?: LocalD1
  CF_ACCOUNT_ID?: string
  CF_API_TOKEN?: string
}

async function cloud<T>(env: CellEnv, path = '', body?: unknown): Promise<T> {
  if (!env.CF_ACCOUNT_ID || !/^[a-f0-9]{32}$/i.test(env.CF_ACCOUNT_ID) || !env.CF_API_TOKEN) {
    throw new Error('Cloud cell configuration unavailable')
  }
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/d1/database${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json() as { success: boolean; result: T }
  if (!response.ok || !data.success) throw new Error(`D1 API rejected request (${response.status})`)
  return data.result
}

async function cloudDatabase(env: CellEnv, name: string) {
  type RemoteDatabase = { name: string; uuid: string }
  const lookup = async () => (await cloud<RemoteDatabase[]>(env, `?name=${encodeURIComponent(name)}`))
    .find(database => database.name === name)
  const existing = await lookup()
  if (existing) return existing.uuid
  try {
    return (await cloud<RemoteDatabase>(env, '', { name })).uuid
  } catch (error) {
    // A concurrent request or lost response can leave the database created.
    const created = await lookup()
    if (created) return created.uuid
    throw error
  }
}

type Table = 'app_requests' | 'types' | 'documents' | 'relations' | 'index_values' | 'events' | 'drafts' | 'import_attempts' | 'plugin_registrations' | 'schema_migrations' | 'library_packs' | 'document_exchange' | 'exchange_identity'

export function openCell(env: CellEnv, id: string) {
  const local = /^local_[0-9a-f]{48}$/.test(id) ? env.LOCAL_CELLS_DB : undefined
  if (!local && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('Invalid cell binding')
  }
  const table = (name: Table) => local ? `${id}_${name}` : name
  const batch = (statements: Statement[]) => measureD1(statements.length, async () => {
    const results = local
      ? await local.batch(statements.map(({ sql, params }) => local.prepare(sql).bind(...params ?? [])))
      : await cloud<QueryResult[]>(env, `/${id}/query`, { batch: statements })
    if (results.length !== statements.length || results.some(result => !result.success)) {
      throw new Error('Cell query failed')
    }
    return results
  })
  async function rows(sql: string, params?: string[]) {
    return (await batch([{ sql, params }]))[0].results ?? []
  }
  return { id, table, batch, rows }
}

export type CellDatabase = ReturnType<typeof openCell>

function registry(env: CellEnv) {
  if (!env.ACCOUNTS_DB) throw new Error('Cell registry unavailable')
  return drizzle(observedAccountsDb(env.ACCOUNTS_DB))
}

export async function findCell(env: CellEnv, userId: string) {
  const [entry] = await registry(env).select().from(cells).where(eq(cells.userId, userId))
  return entry
}

export async function startCell(env: CellEnv, userId: string) {
  const existing = await findCell(env, userId)
  if (existing) {
    await initializeCell(openCell(env, existing.cellDbId))
    return false
  }
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(userId))
  const key = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 48)
  const id = env.LOCAL_CELLS_DB ? `local_${key}` : await cloudDatabase(env, `kata-cell-${key}`)
  await initializeCell(openCell(env, id), true)
  const inserted = await registry(env).insert(cells).values({
    userId, cellDbId: id, createdAt: new Date(),
  }).onConflictDoNothing({ target: cells.userId }).returning({ user: cells.userId })
  return inserted.length > 0
}
