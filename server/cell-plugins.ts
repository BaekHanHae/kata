import {
  importContract, pluginCatalog, reviewChecks, supportsRelease, validateManifest, xlsxRelease, type Manifest, type PluginAttempt, type PluginRegistration,
} from '../src/core/plugin-store'
import { validateCodecDescriptor } from '../src/core/codec-contract'
import { findBuiltinType } from '../src/core/builtin-types'
import { canonicalFields } from '../src/core/sync-documents'
import { validBook, validConversion } from '../src/core/trade-review'
import { estimateSchema } from '../src/core/validator'
import { findCell, openCell, type CellDatabase, type CellEnv } from './cell-storage'

const pageSize = 50
const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}'
const uuidPattern = new RegExp('^' + uuid + '$')
const accountKey = /^[A-Za-z0-9_-]{1,128}$/
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const digest = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))

export class PluginStoreError extends Error {}

function catalogRelease(manifest: Manifest, hash: string) {
  const release = pluginCatalog.find(release => release.releaseHash === hash && supportsRelease(manifest)
    && canonicalFields(release.manifest) === canonicalFields(manifest))
  if (!release) return
  const parsed = validateCodecDescriptor(release.descriptor)
  if (!parsed.valid) return
  const descriptor = parsed.value
  const inputs = descriptor.formats.input.map(format =>
    ({ mediaType: format.mediaType, extensions: format.kind === 'file' ? format.extensions : [] }))
  if (descriptor.codecId !== manifest.id || descriptor.version !== manifest.version || descriptor.releaseHash !== hash
    || canonicalFields(descriptor.transportContract) !== canonicalFields(manifest.requiredContract)
    || canonicalFields(inputs) !== canonicalFields(manifest.inputFormats)
    || canonicalFields(descriptor.permissions.requiredConnections) !== canonicalFields(manifest.requiredConnections)
    || canonicalFields(descriptor.types) !== canonicalFields(manifest.targetTypes.map(target =>
      ({ type: { kind: 'builtin', ...target }, direction: 'output' })))) return
  return { release, descriptor }
}

function registration(cell: CellDatabase, row: Record<string, unknown>): PluginRegistration {
  const manifest = JSON.parse(String(row.manifest)) as Manifest
  const releaseHash = String(row.release_hash)
  const optional = (key: string) => typeof row[key] === 'string' ? row[key] : undefined
  const pinned = row.plugin_id === manifest.id && row.release_version === manifest.version
    ? catalogRelease(manifest, releaseHash) : undefined
  return { id: String(row.id), cellId: cell.id, manifest, releaseHash, compatible: !!pinned, descriptor: pinned?.descriptor,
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
  const rows = await cell.rows(`SELECT * FROM ${cell.table('plugin_registrations')} WHERE id > ? ORDER BY id LIMIT 51`, [after])
  const registrations = rows.slice(0, pageSize).map(row => registration(cell, row))
  return { catalog: pluginCatalog, registrations, next: rows.length > pageSize ? registrations.at(-1)?.id : undefined }
}

export async function registerPlugin(cell: CellDatabase, actor: string, manifest: unknown, hash: unknown, connections?: unknown,
  declaration?: unknown) {
  const result = validateManifest(manifest, connections)
  if ('issue' in result) throw new PluginStoreError(result.issue)
  const pinned = typeof hash === 'string' ? catalogRelease(result.manifest, hash) : undefined
  if (!supportsRelease(result.manifest)) throw new PluginStoreError('unsupported-contract-or-target')
  if (!pinned) throw new PluginStoreError('release-conflict')
  if (declaration !== undefined) {
    const parsed = validateCodecDescriptor(declaration)
    if (!parsed.valid) throw new PluginStoreError('invalid-descriptor')
    if (canonicalFields(parsed.value) !== canonicalFields(pinned.descriptor)) throw new PluginStoreError('release-conflict')
  }
  const { id, version } = result.manifest
  const table = cell.table('plugin_registrations')
  const [, , selected] = await cell.batch([
    // Pre-T04 cells can still have only estimate v1. Add the existing built-in v2 definition without rewriting documents.
    { sql: `INSERT INTO ${cell.table('types')} (name,version,schema) VALUES (?,?,?) ON CONFLICT DO NOTHING`,
      params: [estimateSchema.type_name, String(estimateSchema.type_version), JSON.stringify(estimateSchema)] },
    { sql: `INSERT INTO ${table} (id,plugin_id,release_version,release_hash,manifest,registered_by,registered_at)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(plugin_id,release_version) DO NOTHING`,
      params: [crypto.randomUUID(), id, version, pinned.release.releaseHash, canonicalFields(result.manifest), actor, new Date().toISOString()] },
    { sql: `SELECT * FROM ${table} WHERE plugin_id = ? AND release_version = ?`, params: [id, version] },
  ])
  const row = selected.results?.[0]
  if (!row || row.release_hash !== hash || row.manifest !== canonicalFields(result.manifest)) throw new PluginStoreError('release-conflict')
  return registration(cell, row)
}

async function hasTargetType(cell: CellDatabase, registration: PluginRegistration) {
  const [type] = registration.manifest.targetTypes
  const expected = findBuiltinType(type.typeName, type.typeVersion)
  const [row] = await cell.rows(`SELECT schema FROM ${cell.table('types')} WHERE name = ? AND version = ?`,
    [type.typeName, String(type.typeVersion)])
  if (!expected || typeof row?.schema !== 'string') return false
  try { return canonicalFields(JSON.parse(row.schema)) === canonicalFields(expected) }
  catch { return false }
}

export async function activatePlugin(cell: CellDatabase, actor: string, id: string, checks: unknown) {
  if (!uuidPattern.test(id) || !Array.isArray(checks) || checks.length !== reviewChecks.length
    || !reviewChecks.every(check => checks.includes(check))) throw new PluginStoreError('incomplete-verification')
  const current = await findRegistration(cell, id)
  if (!current.compatible) throw new PluginStoreError('incompatible-release')
  if (!await hasTargetType(cell, current)) throw new PluginStoreError('incompatible-target-type')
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
  await cell.batch([{ sql: `UPDATE ${cell.table('plugin_registrations')}
    SET active=0,deactivated_by=?,deactivated_at=?,credential_id=NULL,credential_hash=NULL WHERE id=? AND active=1`,
    params: [actor, new Date().toISOString(), id] }])
  return findRegistration(cell, id)
}

export async function issuePluginCredential(cell: CellDatabase, userId: string, id: string) {
  if (!accountKey.test(userId) || !uuidPattern.test(id)) throw new PluginStoreError('registration-not-found')
  const current = await findRegistration(cell, id)
  if (!current.active || !current.compatible || !await hasTargetType(cell, current)) throw new PluginStoreError('registration-inactive')
  const token = 'kata_plugin.' + userId + '.' + id + '.' + hex(crypto.getRandomValues(new Uint8Array(32)))
  const [result] = await cell.batch([{ sql: `UPDATE ${cell.table('plugin_registrations')} SET credential_hash=?,credential_id=?
    WHERE id=? AND active=1 AND activated_at=?`, params: [await digest(token), crypto.randomUUID(), id, current.activatedAt!] }])
  if (!result.meta?.changes) throw new PluginStoreError('registration-inactive')
  return token
}

export type PluginScope = { registration: PluginRegistration; tokenId: string; hash: string }

export function pluginWriteGuard(cell: CellDatabase, scope?: PluginScope) {
  if (!scope) return { sql: '1', params: [] }
  if (scope.registration.cellId !== cell.id || !scope.registration.descriptor) return { sql: '0', params: [] }
  return {
    sql: `EXISTS (SELECT 1 FROM ${cell.table('plugin_registrations')}
      WHERE id=? AND active=1 AND credential_hash=? AND credential_id=? AND release_hash=?
        AND plugin_id=? AND release_version=? AND manifest=?)`,
    params: [scope.registration.id, scope.hash, scope.tokenId, scope.registration.releaseHash,
      scope.registration.manifest.id, scope.registration.manifest.version, canonicalFields(scope.registration.manifest)],
  }
}

export async function pluginScopeCurrent(cell: CellDatabase, scope: PluginScope) {
  const guard = pluginWriteGuard(cell, scope)
  return (await cell.rows(`SELECT 1 WHERE ${guard.sql}`, guard.params)).length > 0 && await hasTargetType(cell, scope.registration)
}

export async function readPluginScope(cell: CellDatabase, registrationId: string, token: string) {
  const table = cell.table('plugin_registrations')
  if (!(await cell.rows("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = ?", [table])).length) return

  const hash = await digest(token)
  const [row] = await cell.rows(`SELECT * FROM ${cell.table('plugin_registrations')}
    WHERE id=? AND credential_hash=? AND active=1`, [registrationId, hash])
  if (!row || typeof row.credential_id !== 'string') return
  const entry = registration(cell, row)
  if (entry.compatible && await hasTargetType(cell, entry)) return { registration: entry, tokenId: row.credential_id, hash }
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
  const current = await findRegistration(cell, id)
  const attempts = cell.table('import_attempts')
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

// Server-side review data derived from accepted attempts. The MCP contract and
// stored attempt stay unchanged, including when the registration is retired.
export async function readPluginAttemptReview(cell: CellDatabase, registrationId: string, attemptId: string) {
  if (!uuidPattern.test(registrationId) || !uuidPattern.test(attemptId)) return
  const current = await findRegistration(cell, registrationId)
  const { manifest, descriptor, releaseHash } = current
  const [target] = manifest.targetTypes
  // catalogRelease pins the entire manifest and descriptor. This adapter adds
  // an explicit boundary so a future catalog entry cannot select it by name.
  if (!current.compatible || !descriptor || descriptor.descriptorVersion !== 1
    || manifest.id !== xlsxRelease.id || manifest.version !== xlsxRelease.version || releaseHash !== xlsxRelease.hash
    || descriptor.transportContract?.id !== importContract.id || descriptor.transportContract.version !== importContract.version
    || descriptor.inputSchema.operation !== 'create' || descriptor.outputSchema.success !== 'proposal'
    || !await hasTargetType(cell, current)) return

  const [row] = await cell.rows(`SELECT payload, failed, first_failure
    FROM ${cell.table('import_attempts')} WHERE id=?`, [attemptId])
  if (typeof row?.payload !== 'string') return
  const payload = JSON.parse(row.payload)
  const failed = Number(row.failed) === 1
  const tool = failed ? 'record_import_failure' : 'estimate_propose'
  if (!descriptor.permissions.tools.includes(tool)) return
  const candidate = !failed && payload.type === target.typeName && typeof payload.encoded === 'string'
    ? JSON.parse(payload.encoded)?.candidate : undefined
  const conversion = failed ? payload : candidate?.conversion
  if (conversion?.converter !== manifest.id || conversion.version !== manifest.version
    || (failed ? conversion.id : conversion.attempt) !== attemptId) return

  const evidence = candidate?.evidence
  const observations = []
  if (!failed) {
    if (!validConversion(conversion, {}) || !validBook(evidence)) return
    for (const [field, place] of Object.entries(conversion.locations)) {
      const position = place.sheet + '!' + place.cells
      for (const { value, source } of evidence[field] ?? []) {
        if (source.kind === 'file' && source.original === conversion.file
          && source.version === conversion.hash && source.position === position) {
          observations.push({ field, position, value })
        }
      }
    }
  } else if (typeof conversion.stage !== 'string' || typeof conversion.reason !== 'string'
    || typeof conversion.file !== 'string' || typeof conversion.hash !== 'string'
    || !/^[a-f0-9]{64}$/i.test(conversion.hash)) return

  return {
    registrationId, codecId: manifest.id, version: manifest.version, releaseHash,
    descriptorVersion: descriptor.descriptorVersion, transportContract: descriptor.transportContract,
    target, attemptId, file: conversion.file, fileHash: conversion.hash,
    firstFailure: typeof row.first_failure === 'string' && row.first_failure || undefined,
    observations, failure: failed ? { stage: conversion.stage, reason: conversion.reason } : undefined,
    coverage: 'unassessed' as const,
  }
}
