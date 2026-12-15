import { posAppId } from '../src/core/app-scope'
import { observedAccountsDb } from './accounts-d1'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { apiTokens } from './accounts-schema'
import type { CellEnv } from './cell-storage'

const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const hashCellToken = async (token: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))))

function database(env: CellEnv) {
  if (!env.ACCOUNTS_DB) throw new Error('Account database unavailable')
  return drizzle(observedAccountsDb(env.ACCOUNTS_DB))
}

// Scope is bound into the hashed credential. Changing the prefix invalidates the hash.
export { posAppId } from '../src/core/app-scope'
function newCellToken(appId?: string) {
  if (appId !== undefined && appId !== posAppId) throw new Error('Unknown app')
  return (appId ? 'kata_app_pos_' : 'kata_') + hex(crypto.getRandomValues(new Uint8Array(32)))
}

export async function createCellToken(env: CellEnv, userId: string, name: string, appId?: string) {
  const token = newCellToken(appId)
  await database(env).insert(apiTokens).values({
    id: crypto.randomUUID(), userId, name, appId: appId ?? null, tokenHash: await hashCellToken(token), createdAt: new Date(),
  })
  return token
}

export async function listCellTokens(env: CellEnv, userId: string) {
  const rows = await database(env).select({
    id: apiTokens.id, name: apiTokens.name, appId: apiTokens.appId, hash: apiTokens.tokenHash, createdAt: apiTokens.createdAt,
    lastUsedAt: apiTokens.lastUsedAt, revokedAt: apiTokens.revokedAt,
  }).from(apiTokens).where(eq(apiTokens.userId, userId)).orderBy(desc(apiTokens.createdAt))
  return rows.map(({ hash, ...row }) => ({ ...row, fingerprint: hash.slice(0, 12) }))
}

export async function revokeCellToken(env: CellEnv, userId: string, id: string) {
  const [row] = await database(env).update(apiTokens).set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .returning({ id: apiTokens.id })
  return !!row
}

export async function authenticateCellToken(env: CellEnv, header: string | null, appId?: string) {
  if (appId !== undefined && appId !== posAppId) return undefined
  const token = appId ? header?.match(/^Bearer (kata_app_pos_[a-f0-9]{64})$/i)?.[1] : header?.match(/^Bearer (kata_[a-f0-9]{64})$/i)?.[1]
  if (!token) return undefined
  const [record] = await database(env).update(apiTokens).set({ lastUsedAt: new Date() })
    .where(and(eq(apiTokens.tokenHash, await hashCellToken(token)), isNull(apiTokens.revokedAt),
      appId ? eq(apiTokens.appId, appId) : isNull(apiTokens.appId)))
    .returning({ id: apiTokens.id, userId: apiTokens.userId, name: apiTokens.name })
  return record
}
