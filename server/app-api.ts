import { apps, type AppManifest, type AppRegistry } from '../src/core/app-scope'
import { authenticateCellToken } from './cell-tokens'
import { findCell, initializeCell, openCell, type CellDatabase, type CellEnv } from './cell-storage'
import { indexDocuments, insertDocument, isRecord, pullDocuments } from './cell-documents'
import { customDocumentType, customDefinitionType } from '../src/core/custom-type'
import { packDefinition, parseLibraryPack } from '../src/core/library-pack'
import { reviewVersion, stable } from '../src/core/trade-review'
import { validate, type Candidates } from '../src/core/validator'
import { diffFields, isImportant, revisionType, revisionData } from '../src/core/revision'
import { documentRefs } from '../src/core/sync-documents'
import { resolveLookup } from '../src/core/document-lookups'
import { requireBuiltinType } from '../src/core/builtin-types'

const reply = (body: unknown, status = 200) => Response.json(body, {status, headers:{'Cache-Control':'no-store'}})
function fail(code: string, field: string, status = 400): never {
  throw reply({code, field}, status)
}
export async function serveApp({request, env}: {request: Request; env: CellEnv}, registry: AppRegistry = apps) {
  try {
    const token = await authenticateCellToken(env, request.headers.get('Authorization'), registry)
    const app = token?.appId && registry.get(token.appId)
    if (!token || !app) fail('app_token_required','authorization',401)
    const entry = await findCell(env, token.userId)
    if (!entry) fail('cell_missing','cell',409)
    const cell = openCell(env, entry.cellDbId)
    await initializeCell(cell)
    return await route(cell, request, app)
  } catch (error) {
    return error instanceof Response ? error : reply({code:'internal',field:null},500)
  }
}

type Doc = {id:string; typeKey:string; values:Candidates; createdAt:string; updatedAt:string; head:string}
async function route(cell: CellDatabase, request: Request, app: AppManifest) {
  function permitted(key: string, action: 'read' | 'create' | 'update') {
    return Object.hasOwn(app.permissions, key) && app.permissions[key].includes(action)
  }
  function allow(key: unknown, action: 'read' | 'create' | 'update'): asserts key is string {
    if (typeof key !== 'string' || !permitted(key, action)) fail('forbidden','typeKey',403)
  }
  const url = new URL(request.url)
  const path = url.pathname.slice('/api/app/v1'.length)
  const method = request.method
  const packs = cell.table('library_packs')
  const releases = await cell.rows(`SELECT version,payload,mapping,content_hash FROM ${packs} WHERE id=?`, [app.pack.id])
  const release = releases.find(row => row.version === app.pack.version)
  const installedVersions = releases.map(r => r.version)
  const pack = release ? parseLibraryPack(String(release.payload)) : undefined
  const mapping = new Map<string,string>(JSON.parse(String(release?.mapping ?? '[]')).map(
    (m:{key:string;documentId:string}) => [m.key,m.documentId]))
  const records = release ? await pullDocuments(cell,false) : []
  const byId = new Map(records.map(r => [r.id,r]))
  const types = pack ? [...pack.types.values()].map(t => t.value) : []
  const installed = pack && pack.id === app.pack.id && pack.version === app.pack.version
    && await reviewVersion(pack.value) === release?.content_hash
    && Object.keys(app.permissions).every(key => pack.types.has(key)) && types.every(t => {
    const record = byId.get(mapping.get(String(t.key))!)
    return record?.type === customDefinitionType && stable(record.fields.정의) === stable(packDefinition(t))
  })
  const status = installed ? 'installed' : release ? 'definition_mismatch' : releases.length ? 'version_mismatch' : 'missing'
  if (path === '/schema' && method === 'GET') return reply({app, pack:{...app.pack,installed:!!installed,installedVersions,status},
    permissions:app.permissions, packs:installed ? [app.pack.id+'@'+app.pack.version] : [],
    types:installed ? types.filter(t => Object.hasOwn(app.permissions,String(t.key))).map(t => ({...t,typeKey:t.key})) : []})
  if (!pack || !installed) fail(status,'pack',409)
  const match = /^\/types\/([\w-]+)\/documents(?:\/([\w-]+))?$/.exec(path)
  const transaction = path === '/transactions'
  if (!match && !transaction) fail('route','path',404)
  const [,key,id] = match ?? []
  if (transaction ? method !== 'POST' : !(method === 'GET' || (id ? method === 'PATCH' : method === 'POST')))
    fail('method','method',405)
  if (!transaction) allow(key, method === 'GET' ? 'read' : id ? 'update' : 'create')

  const schemas = pack.types
  const definition = (k:string) => packDefinition(schemas.get(k)!.value)
  const snapshot = (d:Doc) => ({타입정의:'doc:'+mapping.get(d.typeKey), 정의:definition(d.typeKey), 값:d.values})
  const docs = new Map<string,Doc>()
  const heads = new Map(records.filter(r => r.type === revisionType).map(r => [revisionData(r.fields).원본,r]))
  for (const root of records) {
    if (root.type !== customDocumentType) continue
    const head = heads.get('doc:'+root.id)
    const fields = head ? revisionData(head.fields).값 : root.fields
    const k = isRecord(fields.정의) && fields.정의.key
    if (typeof k !== 'string' || !Object.hasOwn(app.permissions,k) || fields.타입정의 !== 'doc:'+mapping.get(k)
      || stable(fields.정의) !== stable(definition(k)) || !isRecord(fields.값)) continue
    docs.set(root.id,{id:root.id,typeKey:k,values:fields.값,createdAt:root.created_at,
      updatedAt:head?.updated_at ?? root.updated_at,head:head?.id ?? root.id})
  }
  function output(d:Doc) {
    const schema = definition(d.typeKey)
    const lookups = Object.fromEntries(schema.fields.filter(f => f.lookup).map(f => [f.name,
      resolveLookup(f,d.values, target => {
        const doc = docs.get(target)
        return doc && permitted(doc.typeKey,'read') ? {type:customDocumentType,fields:snapshot(doc)} : undefined
      })]))
    const readable = permitted(d.typeKey,'read')
    return {id:d.id,typeKey:d.typeKey,revision:schema.revision,values:readable ? d.values : {},lookups:readable ? lookups : {},createdAt:d.createdAt,updatedAt:d.updatedAt}
  }
  const current = docs.get(id)
  if (id && current?.typeKey !== key) fail('not_found','id',404)
  if (method === 'GET') {
    if (current) return reply(output(current))
    const limit = Number(url.searchParams.get('limit') ?? 50)
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail('limit','limit')
    const query = url.searchParams.get('query')?.toLowerCase() ?? ''
    const after = url.searchParams.get('after') ?? ''
    const items = [...docs.values()].filter(d => d.typeKey === key && d.id > after &&
      Object.values(d.values).some(v => String(v).toLowerCase().includes(query))).sort((a,b) => a.id < b.id ? -1 : 1)
    return reply({documents:items.slice(0,limit).map(output),nextAfter:items.length > limit ? items[limit-1].id : null})
  }
  const raw = await request.text()
  if (raw.length > 256*1024) fail('too_large','body',413)
  let body: unknown
  try { body = JSON.parse(raw) } catch { fail('json','body') }
  if (!isRecord(body)) fail('object','body')
  function check(d:Doc) {
    const schema = definition(d.typeKey)
    const targets = schemas.get(d.typeKey)!.value.refTargets as Record<string,{key:string}>
    for (const name of Object.keys(d.values)) {
      if (!schema.fields.some(f => f.name === name)) fail('unknown_field',name)
      if (Array.isArray(d.values[name]) && !schema.fields.some(f => f.name === name && f.type === 'list')) fail('type',name)
    }
    const [issue] = validate(schema.fields,d.values)
    if (issue) fail(issue.code,issue.field.name)
    for (const [field,target] of Object.entries(targets)) {
      const value = d.values[field]
      if (value != null && value !== '' && docs.get(String(value).slice(4))?.typeKey !== target.key) fail('reference_type',field)
    }
    if (new TextEncoder().encode(stable(snapshot(d))).length > 64000) fail('too_large','values',413)
  }
  if (body.appId !== undefined && body.appId !== app.appId) fail('forbidden','appId',403)
  if (current) {
    if (body.expectedUpdatedAt !== current.updatedAt) fail('stale','expectedUpdatedAt',409)
    if (!isRecord(body.values)) fail('object','values')
    const now = new Date(Math.max(Date.now(),Date.parse(current.updatedAt)+1)).toISOString()
    const next = {...current,values:{...current.values,...body.values},updatedAt:now}
    check(next)
    const changes = diffFields(customDocumentType,snapshot(current),snapshot(next))
    if (!changes.length) fail('unchanged','values')
    const fields = {원본:'doc:'+id,이전:'doc:'+current.head,차수:(heads.has('doc:'+id) ?
      revisionData(heads.get('doc:'+id)!.fields).차수 : 1)+1,작성자:app.appId,타입:customDocumentType,값:snapshot(next),
      ...(changes.some(c => isImportant(c.field)) ? {사유:'correction'} : {})}
    const result = await insertDocument(cell,{id:crypto.randomUUID(),type:revisionType,fields,created_at:now,updated_at:now},
      undefined,false,undefined,{rootId:id,id:current.head})
    if (result.status !== 'inserted') fail('stale','expectedUpdatedAt',409)
    docs.set(id,next)
    return reply(output(next))
  }

  const nonce = body.idempotencyKey
  if (typeof nonce !== 'string' || !nonce.trim() || nonce.length > 128) fail('invalid','idempotencyKey')
  const ledger = cell.table('app_requests')
  const digest = await reviewVersion([path,body])
  async function replay() {
    const [row] = await cell.rows(`SELECT digest,result FROM ${ledger} WHERE app=? AND nonce=?`,[app.appId,String(nonce)])
    if (!row) return
    if (row.digest !== digest) fail('idempotency_conflict','idempotencyKey',409)
    const result = JSON.parse(String(row.result))
    for (const saved of transaction ? result.documents : [result]) {
      allow(saved.typeKey,'create')
      if (!permitted(saved.typeKey,'read')) {
        saved.values = {}
        saved.lookups = {}
      } else {
        for (const field of definition(saved.typeKey).fields) {
          if (field.lookup && !permitted(field.lookup.target_type,'read')) delete saved.lookups[field.name]
        }
      }
    }
    return reply(result,201)
  }
  const prior = await replay()
  if (prior) return prior
  const operations = transaction ? body.operations : [{typeKey:key,ref:'document',values:body.values}]
  if (!Array.isArray(operations) || !operations.length || operations.length > 50) fail('invalid','operations')
  const labels = new Map<string,string>()
  const now = new Date().toISOString()
  const created = operations.map((op):Doc => {
    if (!isRecord(op) || [op.op,op.type,op.action].some(v => v !== undefined && v !== 'create')) fail('operation','op')
    allow(op.typeKey,'create')
    if (typeof op.ref !== 'string' || !/^[\w.-]{1,100}$/.test(op.ref) || labels.has(op.ref)) fail('invalid','ref')
    if (!isRecord(op.values)) fail('object','values')
    const id = crypto.randomUUID()
    labels.set(op.ref,id)
    const doc = {id,typeKey:op.typeKey,head:id,createdAt:now,updatedAt:now,values:{...op.values}}
    docs.set(id,doc)
    return doc
  })
  for (const d of created) {
    for (const [field,value] of Object.entries(d.values)) {
      if (!isRecord(value)) continue
      if (!transaction || !definition(d.typeKey).fields.some(f => f.name === field && f.type === 'ref')
        || Object.keys(value).length !== 1 || typeof value.$ref !== 'string' || !labels.has(value.$ref)) fail('invalid_ref',field)
      d.values[field] = 'doc:'+labels.get(value.$ref)
    }
    check(d)
  }
  const result = transaction ? {documents:created.map(output),refs:Object.fromEntries(labels)} : output(created[0])
  const version = String(requireBuiltinType(customDocumentType,1).type_version)
  // Reserve the replay key and insert roots before edges in one atomic cell batch.
  try {
    await cell.batch([
      {sql:`INSERT INTO ${ledger} (app,nonce,digest,result) VALUES (?,?,?,?)`,params:[app.appId,nonce,digest,JSON.stringify(result)]},
      ...created.map(d => ({sql:`INSERT INTO ${cell.table('documents')} (id,type,type_version,fields,created_at,updated_at) VALUES (?,?,?,?,?,?)`,
        params:[d.id,customDocumentType,version,stable(snapshot(d)),now,now]})),
      ...created.map(d => indexDocuments(cell,d.id)),
      ...created.flatMap(d => documentRefs(customDocumentType,snapshot(d)).map(({field,to}) => ({
        sql:`INSERT INTO ${cell.table('relations')} (from_doc,field,to_doc) VALUES (?,?,?)`,params:[d.id,field,to]}))),
    ])
  } catch (error) {
    const concurrent = await replay()
    if (concurrent) return concurrent
    throw error
  }
  return reply(result,201)
}
