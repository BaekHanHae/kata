import { estimateSchema } from './validator'

export type Connection = { kind: 'external-api' | 'local-llm'; id: string }
export type Manifest = {
  manifestVersion: 1
  id: string
  name: string
  version: string
  kind: 'input-converter' | 'export-renderer'
  inputFormats: { mediaType: string; extensions: string[] }[]
  targetTypes: { typeName: string; typeVersion: number }[]
  requiredContract: { id: string; version: number }
  requiredConnections: Connection[]
}
export type PluginRelease = { manifest: Manifest; releaseHash: string; technicalReview: string }
export const reviewChecks = ['normal', 'empty-cell', 'different-trade', 'failure-retry'] as const
export type ReviewCheck = typeof reviewChecks[number]
export type PluginRegistration = {
  id: string; cellId: string; manifest: Manifest; releaseHash: string; compatible: boolean
  registeredAt: string; registeredBy: string; active: boolean
  activatedAt?: string; activatedBy?: string; deactivatedAt?: string; deactivatedBy?: string
}
export type PluginAttempt = {
  id: string; file: string; hash: string; firstFailure?: string; stage?: string; reason?: string; at?: string
  status: 'failed' | 'pending' | 'confirmed' | 'discarded'
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length && keys.every(key => Object.hasOwn(v, key))
const text = (v: unknown, limit: number): v is string =>
  typeof v === 'string' && v.trim() === v && !!v && [...v].length <= limit && !/[\u0000-\u001f\u007f]/u.test(v)
const id = (v: unknown): v is string => text(v, 64) && /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/.test(v)
const version = (v: unknown): v is string => text(v, 32) && /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(v)
const numbered = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0
const unique = <T,>(v: T[], key: (entry: T) => string) => new Set(v.map(key)).size === v.length
const list = (v: unknown, min = 1): v is unknown[] => Array.isArray(v) && v.length >= min && v.length <= 8
const connection = (v: unknown): v is Connection => object(v) && exact(v, ['kind', 'id'])
  && (v.kind === 'external-api' || v.kind === 'local-llm') && id(v.id)

export function validateManifest(value: unknown, requestedConnections: unknown = []):
  { manifest: Manifest } | { issue: string } {
  if (!object(value)) return { issue: 'manifest' }
  if (new TextEncoder().encode(JSON.stringify(value)).length > 16 * 1024) return { issue: 'manifest-size' }
  if (!exact(value, ['manifestVersion', 'id', 'name', 'version', 'kind', 'inputFormats', 'targetTypes',
    'requiredContract', 'requiredConnections']) || value.manifestVersion !== 1) return { issue: 'manifest-fields' }
  if (!id(value.id) || !text(value.name, 80) || !version(value.version)) return { issue: 'release' }
  if (value.kind !== 'input-converter' && value.kind !== 'export-renderer') return { issue: 'kind' }
  const { inputFormats, targetTypes, requiredContract, requiredConnections } = value
  if (!list(inputFormats) || !inputFormats.every(format => object(format) && exact(format, ['mediaType', 'extensions'])
    && text(format.mediaType, 127) && /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(format.mediaType)
    && list(format.extensions, value.kind === 'export-renderer' ? 0 : 1)
    && format.extensions.every(ext => text(ext, 16) && /^\.[a-z0-9]+$/.test(ext))
    && unique(format.extensions, String)) || !unique(inputFormats, format => object(format) ? String(format.mediaType) : '')) return { issue: 'formats' }
  if (!list(targetTypes) || !targetTypes.every(type => object(type) && exact(type, ['typeName', 'typeVersion'])
    && text(type.typeName, 80) && numbered(type.typeVersion))
    || !unique(targetTypes, type => object(type) ? JSON.stringify([type.typeName, type.typeVersion]) : '')) return { issue: 'types' }
  if (!object(requiredContract) || !exact(requiredContract, ['id', 'version']) || !id(requiredContract.id)
    || !numbered(requiredContract.version)) return { issue: 'contract' }
  if (!list(requiredConnections, 0) || !requiredConnections.every(connection)
    || !unique(requiredConnections, entry => entry.kind + ':' + entry.id)) return { issue: 'connections' }
  if (!list(requestedConnections, 0) || !requestedConnections.every(entry => connection(entry)
    && requiredConnections.some(declared => declared.kind === entry.kind && declared.id === entry.id))) {
    return { issue: 'undeclared-connection' }
  }
  return { manifest: value as Manifest }
}

export const importContract = { id: 'kata-mcp-import', version: 1 } as const

export function supportsRelease(manifest: Manifest) {
  const [type] = manifest.targetTypes
  return manifest.kind === 'input-converter' && manifest.requiredConnections.length === 0
    && manifest.requiredContract.id === importContract.id && manifest.requiredContract.version === importContract.version
    && manifest.targetTypes.length === 1 && type?.typeName === estimateSchema.type_name && type?.typeVersion === estimateSchema.type_version
}

export const pluginCatalog: readonly PluginRelease[] = [{
  manifest: {
    manifestVersion: 1, id: 'kata-plugin-xlsx', name: 'XLSX 견적 가져오기', version: '0.3.2', kind: 'input-converter',
    inputFormats: [{ mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extensions: ['.xlsx'] }],
    targetTypes: [{ typeName: estimateSchema.type_name, typeVersion: 2 }],
    requiredContract: importContract, requiredConnections: [],
  },
  releaseHash: 'b0e6d6e7cfc9d8f1e936a336f7864796cd80918f74ec302adea7ccd12fc00f74',
  technicalReview: 'cb5d13a67a2bb90535ad59900bea7d604131a12e',
}]
