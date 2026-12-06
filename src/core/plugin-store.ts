import type { CodecDescriptor } from './codec-contract'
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
export type PluginRelease = { manifest: Manifest; releaseHash: string; technicalReview: string; descriptor: CodecDescriptor }
export const reviewChecks = ['normal', 'empty-cell', 'different-trade', 'failure-retry'] as const
export type ReviewCheck = typeof reviewChecks[number]
export type PluginRegistration = {
  id: string; cellId: string; manifest: Manifest; releaseHash: string; compatible: boolean; descriptor?: CodecDescriptor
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

export const xlsxRelease = {
  id: 'kata-plugin-xlsx',
  version: '0.3.2',
  hash: 'b0e6d6e7cfc9d8f1e936a336f7864796cd80918f74ec302adea7ccd12fc00f74',
} as const
const xlsxMediaType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const xlsxTarget = { typeName: estimateSchema.type_name, typeVersion: 2 }
const mcpSchema = { kind: 'local', path: 'server/cell-mcp.ts', version: importContract.version } as const
const operatorText = { type: 'string', required: true, source: 'person', constraints: [] } as const

export const pluginCatalog: readonly PluginRelease[] = [{
  manifest: {
    manifestVersion: 1, id: xlsxRelease.id, name: 'XLSX 견적 가져오기', version: xlsxRelease.version, kind: 'input-converter',
    inputFormats: [{ mediaType: xlsxMediaType, extensions: ['.xlsx'] }],
    targetTypes: [xlsxTarget],
    requiredContract: importContract, requiredConnections: [],
  },
  releaseHash: xlsxRelease.hash,
  descriptor: {
    descriptorVersion: 1, codecId: xlsxRelease.id, version: xlsxRelease.version, releaseHash: xlsxRelease.hash,
    execution: 'transport', transportContract: importContract,
    formats: {
      input: [{ kind: 'file', mediaType: xlsxMediaType, extensions: ['.xlsx'], profile: '활성 시트의 지정 일본어 견적 양식' }],
      output: [{ kind: 'data', mediaType: 'application/json', profile: 'T04 MCP tool arguments' }],
    },
    types: [{ type: { kind: 'builtin', ...xlsxTarget }, direction: 'output' }],
    capabilities: ['read', 'convert'],
    inputSchema: { operation: 'create', schema: { kind: 'inline', version: 1, fields: {
      workbookCopy: { type: 'object', required: true, source: 'file',
        position: '見積書!B2, B6:D10, E11:E13', constraints: ['활성 시트의 지정 견적 양식'] },
      건명: { ...operatorText, constraints: [] }, 담당: { ...operatorText, constraints: [] },
      유효기한: { ...operatorText, constraints: ['YYYY-MM-DD'] }, 상태: { ...operatorText, constraints: [] },
    } } },
    outputSchema: { success: 'proposal', proposal: mcpSchema, failure: mcpSchema },
    validation: [
      { stage: 'preflight', rejectionReasons: ['지원 양식·필수 셀·숫자 형식 위반'] },
      { stage: 'core', rejectionReasons: ['대상 타입·참조·파일 근거 불일치'] },
      { stage: 'output', rejectionReasons: ['지원 도구 또는 변환 결과 불일치'] },
    ],
    lossPolicy: { checked: [], unassessed: ['v1 실행은 Loss Report를 제공하지 않음'] },
    provenance: { sourceKinds: ['file', 'person'] },
    permissions: { read: ['사용자가 제공한 XLSX 복사본'], tools: ['estimate_propose', 'record_import_failure'],
      outputs: [], requiredConnections: [] },
  },
  technicalReview: 'cb5d13a67a2bb90535ad59900bea7d604131a12e',
}]
