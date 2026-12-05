import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError, type Tool } from '@modelcontextprotocol/sdk/types.js'
import { draftSchemas, type FieldIssue } from '../src/core/validator'
import { fieldIssues, isRecord, readTypedDocuments, referenceIssues } from './cell-documents'
import { parseCandidate, proposeDraft, recordImportFailure } from './cell-drafts'
import { findCell, openCell, initializeCell, type CellDatabase, type CellEnv } from './cell-storage'
import { authenticatePlugin, pluginScopeCurrent, type PluginScope } from './cell-plugins'
import { authenticateCellToken } from './cell-tokens'

const docId = { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,128}$' }
const moneyItem = {
  type: 'object',
  properties: {
    품목: { type: 'string', minLength: 1, maxLength: 40 },
    단가: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
    수량: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
  },
  required: ['품목', '단가', '수량'],
  additionalProperties: false,
}

function fieldSchema(field: FieldIssue['field']) {
  switch (field.type) {
    case 'number': return { type: 'integer', minimum: 0 }
    case 'status': return { type: 'string', enum: field.values }
    case 'date': return { type: 'string', format: 'date', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }
    case 'ref': return { type: 'string', pattern: '^doc:[^\\s:]+$' }
    case 'items': return { type: 'array', minItems: 1, items: moneyItem }
    case 'list': return { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } }
    case 'word': return { type: 'string', minLength: 1, maxLength: 40 }
    default: return { type: 'string', minLength: 1 }
  }
}

function defineTools() {
  const registry = new Map<string, { tool: Tool; type: string; action: 'read' | 'validate' | 'propose' | 'importFailure' }>()
  for (const [key, schema] of Object.entries(draftSchemas)) {
    const prefix = key.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase())
    const fields = {
      type: 'object',
      properties: Object.fromEntries(schema.fields.map(field => [field.name, fieldSchema(field)])),
      required: schema.fields.filter(field => field.required).map(field => field.name),
      additionalProperties: false,
    }
    for (const action of ['read', 'validate', 'propose'] as const) {
      const name = `${prefix}_${action}`
      const description = action === 'read' ? `Read confirmed ${schema.type_name} documents by ID or as a paginated list.`
        : action === 'validate' ? `Check ${schema.type_name} fields and references without saving.`
        : `Submit a ${schema.type_name} draft for a human to confirm.`
      registry.set(name, { type: schema.type_name, action, tool: {
        name, description,
        annotations: { readOnlyHint: action !== 'propose', destructiveHint: false },
        inputSchema: action === 'read' ? {
          type: 'object',
          properties: { id: docId, after: docId, limit: { type: 'integer', minimum: 1, maximum: 100 } },
          additionalProperties: false,
        } : { type: 'object', properties: action === 'propose' ? { fields, proposalId: docId, candidate: { type: 'object' },
          input: { enum: ['agent', 'plugin'] } } : { fields }, required: ['fields'], additionalProperties: false },
      } })
    }
  }
  registry.set('record_import_failure', { type: '', action: 'importFailure', tool: {
    name: 'record_import_failure', description: 'Record a failed file conversion in the draft inbox.',
    inputSchema: { type: 'object', additionalProperties: false,
      properties: Object.fromEntries(['id', 'file', 'hash', 'converter', 'version', 'stage', 'reason', 'firstFailure']
        .map(key => [key, { type: 'string' }])), required: ['id', 'file', 'hash', 'converter', 'version', 'stage', 'reason'] },
  } })
  return registry
}

const tools = defineTools()
const structured = (value: Record<string, unknown>) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
  structuredContent: value,
})

export function addTools(server: Server, cell: CellDatabase, submitter: { tokenId: string; name: string }, scope?: PluginScope) {
  const allowed = (name: string) => scope ? scope.registration.descriptor?.permissions.tools.includes(name) === true
    : name !== 'record_import_failure'
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: scope && !await pluginScopeCurrent(cell, scope)
      ? [] : [...tools.values()].map(({ tool }) => tool).filter(tool => allowed(tool.name)),
  }))
  server.setRequestHandler(CallToolRequestSchema, async request => {
    const name = request.params.name
    const entry = tools.get(name)
    if (!entry || !allowed(name) || scope && !await pluginScopeCurrent(cell, scope)) {
      throw new McpError(ErrorCode.InvalidParams, 'Tool unavailable for this credential')
    }
    const { type, action } = entry
    const args = request.params.arguments ?? {}
    const manifest = scope?.registration.manifest
    const properties = entry.tool.inputSchema.properties ?? {}
    if (scope && Object.keys(args).some(key => !Object.hasOwn(properties, key))) {
      throw new McpError(ErrorCode.InvalidParams, 'Unexpected plugin argument')
    }
    // requiredContract is a store label. T04 sends no contract-name field;
    // the authenticated registration pins the converter name, version and target.
    const matches = (data: unknown) => manifest && isRecord(data)
      && data.converter === manifest.id && data.version === manifest.version
    if (action === 'importFailure') {
      if (!matches(args)) throw new McpError(ErrorCode.InvalidParams, 'Wrong registered converter or release')
      try { return structured({ id: await recordImportFailure(cell, args, submitter, scope) }) }
      catch { throw new McpError(ErrorCode.InvalidParams, 'Invalid follow-up, attempt ID conflict, or inactive registration') }
    }
    if ((args.input === 'plugin') !== !!scope) {
      throw new McpError(ErrorCode.InvalidParams, 'Plugin submissions require the registered plugin credential')
    }
    if (scope && (!isRecord(args.candidate) || !matches(args.candidate.conversion)
      || !manifest?.targetTypes.some(target => target.typeName === type))) {
      throw new McpError(ErrorCode.InvalidParams, 'Wrong registered converter, release or target')
    }
    if (action === 'read') {
      const { id, after, limit } = args
      const validId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
      if (Object.keys(args).some(key => !['id', 'after', 'limit'].includes(key))
        || (id !== undefined && !validId(id)) || (after !== undefined && !validId(after))
        || (limit !== undefined && (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100))) {
        throw new McpError(ErrorCode.InvalidParams, 'Invalid document lookup')
      }
      return structured(await readTypedDocuments(cell, type, id, after, limit))
    }

    const fields = args.fields
    const issues = fieldIssues(type, fields)
    if (!issues.length && isRecord(fields)) issues.push(...await referenceIssues(cell, type, fields))
    if (issues.length || !isRecord(fields)) return structured({ valid: false, issues })
    if (action === 'validate') return structured({ valid: true, issues: [] })
    const { input, candidate, proposalId } = args
    if (input !== undefined && input !== 'agent' && input !== 'plugin' || proposalId !== undefined && typeof proposalId !== 'string') {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid proposal')
    }
    const parsed = parseCandidate(candidate, type, fields, input === 'plugin')
    if (!parsed || parsed.conversion && proposalId !== undefined && parsed.conversion.attempt !== proposalId) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid candidate or incomplete conversion record')
    }
    try { return structured({ valid: true, issues: [], draftId: await proposeDraft(cell, type, fields, submitter, parsed, proposalId, scope) }) }
    catch { throw new McpError(ErrorCode.InvalidParams, 'Invalid attempt ID, first failure, conflicting proposal, or inactive registration') }
  })
}

const maxRequestSize = 128 * 1024
const json = (message: string, status: number, extra?: Record<string, string>) =>
  Response.json({ message }, { status, headers: { 'Cache-Control': 'no-store', ...extra } })

export async function serveCellMcp({ request, env }: { request: Request; env: CellEnv }) {
  if (request.method !== 'POST') return json('Method not allowed', 405, { Allow: 'POST' })
  const origin = request.headers.get('Origin')
  if (origin && (!env.BETTER_AUTH_URL || origin !== new URL(env.BETTER_AUTH_URL).origin)) {
    return json('Origin not allowed', 403)
  }
  try {
    const authorization = request.headers.get('Authorization')
    const plugin = await authenticatePlugin(env, authorization)
    const token = plugin ? undefined : await authenticateCellToken(env, authorization)
    if (!plugin && !token) return json('Valid cell credential required', 401, { 'WWW-Authenticate': 'Bearer' })
    const entry = token && await findCell(env, token.userId)
    if (!plugin && !entry) return json('Cell not found', 403)
    const cell = plugin?.cell ?? openCell(env, entry!.cellDbId)
    const submitter = plugin ? { tokenId: plugin.scope.tokenId, name: plugin.scope.registration.manifest.name }
      : { tokenId: token!.id, name: token!.name }
    if (Number(request.headers.get('Content-Length')) > maxRequestSize) return json('Request too large', 413)
    // The SDK performs protocol parsing and response negotiation.
    const raw = await request.arrayBuffer()
    if (raw.byteLength > maxRequestSize) return json('Request too large', 413)
    const boundedRequest = new Request(request.url, { method: 'POST', headers: request.headers, body: raw })
    const server = new Server({ name: 'kata-cell', version: '1.0.0' }, { capabilities: { tools: {} } })
    await initializeCell(cell)
    addTools(server, cell, submitter, plugin?.scope)
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    await server.connect(transport)
    try {
      const response = await transport.handleRequest(boundedRequest)
      const headers = new Headers(response.headers)
      headers.set('Cache-Control', 'no-store')
      return new Response(response.body, { status: response.status, headers })
    } finally {
      await server.close()
    }
  } catch {
    return json('Cell service unavailable', 503)
  }
}
