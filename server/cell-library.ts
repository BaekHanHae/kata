import { customDefinitionType, normalizedName, readDefinition } from '../src/core/custom-type'
import { bad, inspectLibraryPack, packDefinition, packKey, parseLibraryPack, type LibraryPack } from '../src/core/library-pack'
import { reviewVersion, stable } from '../src/core/trade-review'
import { requireBuiltinType } from '../src/core/builtin-types'
import { initializeCell, type CellDatabase } from './cell-storage'

type Mapping = { key: string; revision: number; documentId: string; reuse: boolean }
type Stored = { id: string; version: string; content_hash: string; file_hash: string; payload: string; mapping: string }
const definitionStorage = requireBuiltinType(customDefinitionType, 1)

const releasesSnapshot = (cell: CellDatabase) => `SELECT json_group_array(json_array(version, content_hash))
  FROM (SELECT version, content_hash FROM ${cell.table('library_packs')} WHERE id = ? ORDER BY version)`

const definitionsSnapshot = (cell: CellDatabase) => `SELECT json_group_array(json_array(id, fields)) AS snapshot
  FROM (SELECT id, fields FROM ${cell.table('documents')} WHERE type = ? ORDER BY id)`

async function inspect(cell: CellDatabase, text: string) {
  const pack = parseLibraryPack(text)
  const key = packKey(pack.id, pack.version)
  const [fileBytes, contentHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
    reviewVersion(pack.value),
  ])
  const fileHash = Array.from(new Uint8Array(fileBytes), byte => byte.toString(16).padStart(2, '0')).join('')
  const table = cell.table('library_packs')
  const [exists] = await cell.rows("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = ?", [table])
  const releases = (exists ? await cell.rows(
    `SELECT id, version, content_hash, file_hash, payload, mapping FROM ${table} WHERE id = ? ORDER BY version`, [pack.id],
  ) : []) as Stored[]
  const lineage = JSON.stringify(releases.map(row => [row.version, row.content_hash]))
  const current = releases.find(row => row.version === pack.version)
  if (current && current.content_hash !== contentHash) bad('/version', 'release-conflict')

  const installed = new Map<string, LibraryPack>()
  const receipts = new Map<string, Stored>()
  await collectDependencies(pack, 0)
  async function collectDependencies(from: LibraryPack, depth: number) {
    for (const [id, entry] of from.dependencies) {
      if (depth >= 32) bad(entry.path, 'dependency-depth')
      const version = String(entry.value.version)
      const dependency = packKey(id, version)
      if (!exists || dependency === key || installed.has(dependency)) continue
      const [result] = await cell.rows(
        `SELECT id, version, content_hash, file_hash, payload, mapping FROM ${table} WHERE id = ? AND version = ?`, [id, version],
      ) as Stored[]
      if (!result) continue
      const stored = parseLibraryPack(result.payload)
      if (stored.id !== id || stored.version !== version || await reviewVersion(stored.value) !== result.content_hash) {
        bad(entry.path, 'stored-dependency-conflict')
      }
      installed.set(dependency, stored)
      receipts.set(dependency, result)
      await collectDependencies(stored, depth + 1)
    }
  }

  const analysis = inspectLibraryPack(pack, installed)
  const dependencies = analysis.dependencies.map(({ id, version }) => {
    const receipt = receipts.get(packKey(id, version))!
    return { id, version, contentHash: receipt.content_hash, fileHash: receipt.file_hash }
  })
  for (const release of releases) {
    const prior = parseLibraryPack(release.payload)
    for (const [id, entry] of pack.types) {
      const existing = prior.types.get(id)
      if (existing && existing.value.revision === entry.value.revision && stable(existing.value) !== stable(entry.value)) {
        bad(entry.path + '/revision', 'type-version-conflict')
      }
    }
    for (const category of ['chains', 'skins'] as const) {
      for (const [id, entry] of pack[category]) {
        const existing = prior[category].get(id)
        if (existing && existing.value.version === entry.value.version && stable(existing.value) !== stable(entry.value)) {
          bad(entry.path + '/version', 'component-conflict')
        }
      }
    }
  }

  const [docs] = await cell.rows("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = ?", [cell.table('documents')])
  const [state] = docs ? await cell.rows(definitionsSnapshot(cell), [customDefinitionType]) : []
  const snapshot = String(state?.snapshot ?? '[]')
  const rows = (JSON.parse(snapshot) as [string, string][]).map(([documentId, raw]) => {
    const definition = readDefinition(JSON.parse(raw).정의)
    if (!definition) bad('/types', 'stored-type-invalid')
    return { documentId, definition }
  })
  let mapping: Mapping[]
  if (current) {
    mapping = JSON.parse(current.mapping) as Mapping[]
  } else {
    mapping = []
    for (const { value, path } of pack.types.values()) {
      const definition = packDefinition(value)
      for (const row of rows) {
        if (row.definition.key !== definition.key && normalizedName(row.definition.name) === normalizedName(definition.name)) {
          bad(path + '/name', 'type-name-conflict')
        }
      }
      const exact = rows.filter(row => row.definition.key === definition.key && row.definition.revision === definition.revision)
      if (exact.length > 1 || exact.some(row => stable(row.definition) !== stable(definition))) bad(path + '/revision', 'type-version-conflict')
      const saved = exact[0]
      const namespace = await reviewVersion([cell.id, key, definition.key, definition.revision])
      mapping.push({ key: definition.key, revision: definition.revision,
        documentId: saved?.documentId ?? 'pack-' + namespace, reuse: !!saved })
    }
  }
  const preview = {
    id: pack.id, version: pack.version, fileHash, contentHash, dependencies, mapping,
    state: current ? 'already-applied' as const : 'ready' as const,
    // Return the reviewed structures and sample values, including unresolved evidence status.
    pack: pack.value, evidence: analysis.evidence,
    confirmation: await reviewVersion([cell.id, fileHash, contentHash, dependencies, snapshot, lineage, mapping]),
  }
  return { pack, preview, snapshot, lineage }
}

export async function previewCellLibraryPack(cell: CellDatabase, text: string) {
  return (await inspect(cell, text)).preview
}

export async function applyCellLibraryPack(cell: CellDatabase, text: string, confirmation: string, actor: string) {
  const { preview, pack, snapshot, lineage } = await inspect(cell, text)
  if (preview.state === 'already-applied') return preview
  if (preview.confirmation !== confirmation) bad('/', 'stale-preview')
  await initializeCell(cell)
  const table = cell.table('library_packs'), documents = cell.table('documents')
  const now = new Date().toISOString()
  const statements = [{
    // An old preview must abort the whole batch, including every type insertion.
    sql: `INSERT INTO ${table} (id, version, content_hash, file_hash, payload, mapping, applied_by, applied_at)
      VALUES (?, ?, CASE WHEN (${definitionsSnapshot(cell)}) = ? AND (${releasesSnapshot(cell)}) = ? THEN ? ELSE '' END, ?, ?, ?, ?, ?)`,
    params: [pack.id, pack.version, customDefinitionType, snapshot, pack.id, lineage, preview.contentHash, preview.fileHash,
      stable(pack.value), stable(preview.mapping), actor, now],
  }]
  for (const entry of preview.mapping) {
    if (entry.reuse) continue
    const definition = packDefinition(pack.types.get(entry.key)!.value)
    statements.push({
      sql: `INSERT INTO ${documents} (id, type, type_version, fields, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      params: [entry.documentId, definitionStorage.type_name, String(definitionStorage.type_version), stable({ 정의: definition }), now, now],
    }, {
      sql: `INSERT INTO ${cell.table('index_values')} (doc_id, field, value) VALUES (?, '타입', ?)`,
      params: [entry.documentId, definitionStorage.type_name],
    })
  }

  try {
    await cell.batch(statements)
  } catch (error) {
    const latest = (await inspect(cell, text)).preview
    if (latest.state === 'already-applied') return latest
    if (latest.confirmation !== confirmation) bad('/', 'stale-preview')
    throw error
  }
  return { ...preview, state: 'applied' as const }
}
