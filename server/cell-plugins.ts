import {
  pluginCatalog, reviewChecks, supportsRelease, validateManifest, type Manifest, type PluginAttempt, type PluginRegistration,
} from '../src/core/plugin-store'
import { canonicalFields } from '../src/core/sync-documents'
import { estimateSchema } from '../src/core/validator'
import { attemptTableStatement, findCell, openCell, type CellDatabase, type CellEnv } from './cell-storage'

const pageSize = 50
const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}'
const uuidPattern = new RegExp('^' + uuid + '$')
const accountKey = /^[A-Za-z0-9_-]{1,128}$/
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const digest = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))

export class PluginStoreError extends Error {}

export async function ensurePluginStore(cell: CellDatabase) {
  const table = cell.table('plugin_registrations')
  await cell.batch([
    { sql: `CREATE TABLE IF NOT EXISTS ${table} (
      id TEXT PRIMARY KEY, plugin_id TEXT NOT NULL, release_version TEXT NOT NULL, release_hash TEXT NOT NULL,
      manifest TEXT NOT NULL, registered_by TEXT NOT NULL, registered_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 0, activated_by TEXT, activated_at TEXT, deactivated_by TEXT, deactivated_at TEXT,
      review_checks TEXT, credential_id TEXT, credential_hash TEXT, UNIQUE(plugin_id, release_version)
    )` },
    { sql: `CREATE UNIQUE INDEX IF NOT EXISTS ${table}_active ON ${table}(plugin_id) WHERE active = 1` },
  ])
}

function catalogRelease(manifest: Manifest, hash: string) {
  return pluginCatalog.find(release => release.releaseHash === hash && supportsRelease(manifest)
    && canonicalFields(release.manifest) === canonicalFields(manifest))
}

function registration(cell: CellDatabase, row: Record<string, unknown>): PluginRegistration {
  const manifest = JSON.parse(String(row.manifest)) as Manifest
  const releaseHash = String(row.release_hash)
  const optional = (key: string) => typeof row[key] === 'string' ? row[key] : undefined
  return { id: String(row.id), cellId: cell.id, manifest, releaseHash, compatible: !!catalogRelease(manifest, releaseHash),
    registeredAt: String(row.registered_at), registeredBy: String(row.registered_by), active: Number(row.active) === 1,
    activatedAt: optional('activated_at'), activatedBy: optional('activated_by'),
    deactivatedAt: optional('deactivated_at'), deactivatedBy: optional('deactivated_by') }
}

async function findRegistration(cell: CellDatabase, id: string) {
  const [row] = await cell.rows(`SELECT * FROM ${cell.table('plugin_registrations')} WHERE id = ?`, [id])
  if (!row) throw new PluginStoreError('registration-not-found')
  return registration(cell, row)
}

export async function listPlugins(cell: CellDatabase, after = '') {
  await ensurePluginStore(cell)
  const rows = await cell.rows(`SELECT * FROM ${cell.table('plugin_registrations')} WHERE id > ? ORDER BY id LIMIT 51`, [after])
  const registrations = rows.slice(0, pageSize).map(row => registration(cell, row))
  return { catalog: pluginCatalog, registrations, next: rows.length > pageSize ? registrations.at(-1)?.id : undefined }
}

export async function registerPlugin(cell: CellDatabase, actor: string, manifest: unknown, hash: unknown, connections?: unknown) {
  const result = validateManifest(manifest, connections)
  if ('issue' in result) throw new PluginStoreError(result.issue)
  if (typeof hash !== 'string' || !catalogRelease(result.manifest, hash)) {
    throw new PluginStoreError('릴리스·계약·대상 타입이 카탈로그와 일치해야 합니다 / Match the catalog release, contract and target type.')
  }
  const { id, version } = result.manifest
  await ensurePluginStore(cell)
  const table = cell.table('plugin_registrations')
  const [, , selected] = await cell.batch([
    // Pre-T04 cells can still have only estimate v1. Add the existing built-in v2 definition without rewriting documents.
    { sql: `INSERT INTO ${cell.table('types')} (name,version,schema) VALUES (?,?,?) ON CONFLICT DO NOTHING`,
      params: [estimateSchema.type_name, String(estimateSchema.type_version), JSON.stringify(estimateSchema)] },
    { sql: `INSERT INTO ${table} (id,plugin_id,release_version,release_hash,manifest,registered_by,registered_at)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(plugin_id,release_version) DO NOTHING`,
      params: [crypto.randomUUID(), id, version, hash, canonicalFields(result.manifest), actor, new Date().toISOString()] },
    { sql: `SELECT * FROM ${table} WHERE plugin_id = ? AND release_version = ?`, params: [id, version] },
  ])
  const row = selected.results?.[0]
  if (!row || row.release_hash !== hash || row.manifest !== canonicalFields(result.manifest)) throw new PluginStoreError('release-conflict')
  return registration(cell, row)
}

export async function activatePlugin(cell: CellDatabase, actor: string, id: string, checks: unknown) {
  if (!uuidPattern.test(id) || !Array.isArray(checks) || checks.length !== reviewChecks.length
    || !reviewChecks.every(check => checks.includes(check))) throw new PluginStoreError('incomplete-verification')
  await ensurePluginStore(cell)
  const current = await findRegistration(cell, id)
  if (!current.compatible) throw new PluginStoreError('incompatible-release')
  const type = current.manifest.targetTypes[0]
  const [schema] = await cell.rows(`SELECT version FROM ${cell.table('types')} WHERE name = ? AND version = ?`,
    [type.typeName, String(type.typeVersion)])
  if (!schema) throw new PluginStoreError('incompatible-target-type')
  const table = cell.table('plugin_registrations')
  const now = new Date().toISOString()
  await cell.batch([
    { sql: `UPDATE ${table} SET active=0,deactivated_by=?,deactivated_at=?,credential_id=NULL,credential_hash=NULL
      WHERE plugin_id=? AND id<>? AND active=1`, params: [actor, now, current.manifest.id, id] },
    { sql: `UPDATE ${table} SET active=1,activated_by=?,activated_at=?,review_checks=? WHERE id=? AND active=0`,
      params: [actor, now, JSON.stringify(reviewChecks), id] },
  ])
  return findRegistration(cell, id)
}

export async function deactivatePlugin(cell: CellDatabase, actor: string, id: string) {
  if (!uuidPattern.test(id)) throw new PluginStoreError('registration-not-found')
  await ensurePluginStore(cell)
  await cell.batch([{ sql: `UPDATE ${cell.table('plugin_registrations')}
    SET active=0,deactivated_by=?,deactivated_at=?,credential_id=NULL,credential_hash=NULL WHERE id=? AND active=1`,
    params: [actor, new Date().toISOString(), id] }])
  return findRegistration(cell, id)
}

export async function issuePluginCredential(cell: CellDatabase, userId: string, id: string) {
  if (!accountKey.test(userId) || !uuidPattern.test(id)) throw new PluginStoreError('registration-not-found')
  await ensurePluginStore(cell)
  const current = await findRegistration(cell, id)
  if (!current.active || !current.compatible) throw new PluginStoreError('registration-inactive')
  const token = 'kata_plugin.' + userId + '.' + id + '.' + hex(crypto.getRandomValues(new Uint8Array(32)))
  const [result] = await cell.batch([{ sql: `UPDATE ${cell.table('plugin_registrations')} SET credential_hash=?,credential_id=?
    WHERE id=? AND active=1 AND activated_at=?`, params: [await digest(token), crypto.randomUUID(), id, current.activatedAt!] }])
  if (!result.meta?.changes) throw new PluginStoreError('registration-inactive')
  return token
}

export type PluginScope = { registration: PluginRegistration; tokenId: string; hash: string }

export function pluginWriteGuard(cell: CellDatabase, scope?: PluginScope) {
  if (!scope) return { sql: '1', params: [] }
  return {
    sql: `EXISTS (SELECT 1 FROM ${cell.table('plugin_registrations')}
      WHERE id=? AND active=1 AND credential_hash=? AND credential_id=? AND release_hash=?)`,
    params: [scope.registration.id, scope.hash, scope.tokenId, scope.registration.releaseHash],
  }
}

export async function readPluginScope(cell: CellDatabase, registrationId: string, token: string) {
  await ensurePluginStore(cell)
  const hash = await digest(token)
  const [row] = await cell.rows(`SELECT * FROM ${cell.table('plugin_registrations')}
    WHERE id=? AND credential_hash=? AND active=1`, [registrationId, hash])
  if (!row || typeof row.credential_id !== 'string') return
  const entry = registration(cell, row)
  if (entry.compatible) return { registration: entry, tokenId: row.credential_id, hash }
}

const credentialPattern = new RegExp('^Bearer (kata_plugin\\.([A-Za-z0-9_-]{1,128})\\.(' + uuid + ')\\.[a-f0-9]{64})$')
export async function authenticatePlugin(env: CellEnv, authorization: string | null) {
  const parts = authorization?.match(credentialPattern)
  if (!parts) return
  const [, token, accountId, id] = parts
  const entry = await findCell(env, accountId)
  if (!entry) return
  const cell = openCell(env, entry.cellDbId)
  const scope = await readPluginScope(cell, id, token)
  if (scope) return { cell, scope }
}

export async function listPluginAttempts(cell: CellDatabase, id: string, after = '') {
  if (!uuidPattern.test(id) || after && !uuidPattern.test(after)) throw new PluginStoreError('invalid-attempt-list')
  await ensurePluginStore(cell)
  const current = await findRegistration(cell, id)
  const attempts = cell.table('import_attempts')
  await cell.batch([attemptTableStatement(cell)])
  const rows = await cell.rows(`SELECT a.*, d.created_at AS draft_at, c.created_at AS document_at
    FROM ${attempts} AS a LEFT JOIN ${cell.table('drafts')} AS d ON d.id=a.id
    LEFT JOIN ${cell.table('documents')} AS c ON c.id=a.id
    WHERE a.id>? AND (CASE WHEN a.failed=1 THEN
      json_extract(a.payload,'$.converter')=? AND json_extract(a.payload,'$.version')=? ELSE
      json_extract(json_extract(a.payload,'$.encoded'),'$.candidate.conversion.converter')=?
        AND json_extract(json_extract(a.payload,'$.encoded'),'$.candidate.conversion.version')=? END)
    ORDER BY a.id LIMIT 51`, [after, current.manifest.id, current.manifest.version, current.manifest.id, current.manifest.version])
  const result: PluginAttempt[] = rows.slice(0, pageSize).map(row => {
    const payload = JSON.parse(String(row.payload))
    const failure = Number(row.failed) === 1
    const detail = failure ? payload : JSON.parse(payload.encoded).candidate.conversion
    return { id: String(row.id), file: detail.file, hash: detail.hash, firstFailure: detail.firstFailure,
      stage: detail.stage, reason: detail.reason, at: detail.at ?? row.document_at ?? row.draft_at ?? undefined,
      status: failure ? 'failed' : row.document_at ? 'confirmed' : row.draft_at ? 'pending' : 'discarded' }
  })
  return { attempts: result, next: rows.length > pageSize ? result.at(-1)?.id : undefined }
}
