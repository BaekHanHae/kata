import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CellTokens } from '../src/components/cell-management'
import { initializeCell } from '../server/cell-storage'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localApp } from '../scripts/pos-local'
import { authenticateCellToken, createCellToken, listCellTokens, posAppId, revokeCellToken } from '../server/cell-tokens'
import { serveApp } from '../server/app-api'
import { pullDocuments, pushDocuments, readDocumentLookups } from '../server/cell-documents'

const path = (type:string) => '/types/pos-'+type+'/documents'
async function setup(seed=true) {
  const state = await localApp(seed)
  const call = async (path:string, method='GET', body?:unknown, token=state.token) => {
    const request = new Request('http://localhost/api/app/v1'+path,{method,
      headers:token ? {Authorization:'Bearer '+token} : {},body:JSON.stringify(body)})
    const r = await serveApp({request,env:state.env})
    return {status:r.status,data:await r.json()}
  }
  return {...state,call}
}

test('app authentication, revocation, pack and action boundaries',async t => {
  const {call,db,env,token,cell} = await setup()
  assert.equal((await listCellTokens(env,'local'))[0].appId,posAppId)
  t.after(() => db.close())
  const legacy = await createCellToken(env,'local','legacy')
  assert.ok(await authenticateCellToken(env,'Bearer '+legacy))
  assert.equal(await authenticateCellToken(env,'Bearer '+token),undefined)
  for (const credential of ['',legacy,legacy.replace('kata_','kata_app_pos_')])
    assert.equal((await call('/schema','GET',undefined,credential)).status,401)
  assert.equal((await call(path('other'))).status,403)
  assert.equal((await call(path('store'),'POST',{})).status,403)
  assert.equal((await call(path('store')+'/x','DELETE')).status,405)
  const schema = (await call('/schema')).data
  assert.equal(schema.pack.installed,true)
  assert.equal(schema.types.length,10)
  assert.equal(schema.types.find((x:any) => x.key === 'pos-line').refTargets.상품.key,'pos-product')
  db.exec(`UPDATE ${cell.table('library_packs')} SET version='2.0.0'`)
  assert.equal((await call('/schema')).data.pack.status,'version_mismatch')
  assert.equal((await call(path('product'))).status,409)
  const id = db.prepare("SELECT id FROM api_tokens WHERE name='POS'").get()!.id
  assert.ok(await revokeCellToken(env,'local',String(id)))
  assert.equal((await call('/schema')).status,401)
  const empty = await setup(false)
  t.after(() => empty.db.close())
  assert.equal((await empty.call('/schema')).data.pack.status,'missing')
  assert.equal((await empty.call(path('product'))).status,409)
})

test('app reads, typed refs, partial revisions and live lookups',async t => {
  const {call,db,cell} = await setup()
  t.after(() => db.close())
  const product = (await call(path('product')+'?query=샘플상품')).data.documents[0]
  const item = path('product')+'/'+product.id
  assert.deepEqual((await call(item)).data,product)
  assert.equal((await call(path('product')+'?query=absent')).data.documents.length,0)
  const line = (await call(path('line'))).data.documents[0]
  const receipt = (await call(path('receipt'))).data.documents[0]
  assert.equal(line.values.상품,'doc:'+product.id)
  assert.equal(line.values.영수증,'doc:'+receipt.id)
  const patch = {expectedUpdatedAt:product.updatedAt,values:{상품명:'새상품',현재판매가격:900}}
  const changed = await call(item,'PATCH',patch)
  assert.equal(changed.status,200,JSON.stringify(changed.data))
  assert.equal(changed.data.values.상품코드,product.values.상품코드)
  assert.deepEqual((await call(item)).data,changed.data)
  assert.equal((await call(item,'PATCH',patch)).status,409)
  assert.equal((await readDocumentLookups(cell))[line.id].상품명표시.value,'새상품')
  assert.equal((await call(path('line'))).data.documents[0].lookups.상품명표시.value,'새상품')
  const race = await Promise.all([901,902].map(price => call(item,'PATCH',{
    expectedUpdatedAt:changed.data.updatedAt,values:{현재판매가격:price},
  })))
  assert.deepEqual(race.map(r => r.status).sort(),[200,409])
  const create = (values:unknown) => call(path('line'),'POST',{values,idempotencyKey:'line'})
  assert.equal((await create({...line.values,상품:'doc:'+receipt.id})).data.code,'reference_type')
  assert.equal((await create({...line.values,상품명표시:'x'})).data.code,'read-only')
  assert.equal((await create({...line.values,수량:'2'})).data.field,'수량')
  const success = await create({...line.values,행번호:2})
  assert.equal(success.status,201)
  assert.deepEqual(await create({...line.values,행번호:2}),success)
  assert.equal((await create(line.values)).status,409)
})

test('sale atomicity including injected mid-batch failure, concurrent replay and pagination',async t => {
  const {db,cell,call,interrupt} = await setup()
  t.after(() => db.close())
  const operations = []
  const sampleId = (await call(path('receipt'))).data.documents[0].id
  for (const ref of ['receipt','line','payment']) {
    const {typeKey,values} = (await call(path(ref))).data.documents[0]
    if (ref === 'receipt') values.영수증번호 = 'SALE-2'
    else values.영수증 = {$ref:'receipt'}
    operations.push({ref,typeKey,values})
  }
  const post = () => call('/transactions','POST',{idempotencyKey:'sale',operations})
  const count = async () => (await pullDocuments(cell)).length
  const before = await count()
  operations[2].values.영수증 = {$ref:'line'}
  assert.equal((await post()).status,400)
  assert.equal(await count(),before)
  operations[2].values.영수증 = {$ref:'receipt'}
  interrupt()
  assert.equal((await post()).status,500)
  assert.equal(await count(),before)
  const [sale,retry] = await Promise.all([post(),post()])
  assert.equal(sale.status,201,JSON.stringify(sale.data))
  assert.deepEqual(sale,retry)
  assert.deepEqual(await post(),sale)
  assert.equal(await count(),before+3)
  assert.equal(sale.data.documents[1].values.영수증,'doc:'+sale.data.refs.receipt)
  assert.equal((await readDocumentLookups(cell))[sale.data.refs.payment].영수증번호표시.value,'SALE-2')
  await initializeCell(cell)
  const synced = await pullDocuments(cell)
  const receipt = synced.find(r => r.id === sale.data.refs.receipt)!
  assert.equal((await pushDocuments(cell,[receipt]))[0].status,'skipped')
  const copy = {...receipt,id:crypto.randomUUID(),fields:{...receipt.fields,
    값:{...sale.data.documents[0].values,영수증번호:'SYNC-TEST'}}}
  assert.equal((await pushDocuments(cell,[copy]))[0].status,'inserted')
  await initializeCell(cell)
  assert.ok((await pullDocuments(cell)).some(r => r.id === copy.id))
  assert.deepEqual(await post(),sale)
  operations[0].values.영수증번호 = 'SALE-3'
  assert.equal((await post()).status,409)
  const page = (await call(path('receipt')+'?limit=1')).data
  const next = (await call(path('receipt')+'?limit=1&after='+page.nextAfter)).data
  assert.notEqual(next.documents[0].id,page.documents[0].id)
  assert.equal(next.nextAfter,next.documents[0].id)
  const last = (await call(path('receipt')+'?limit=1&after='+next.nextAfter)).data
  assert.equal(last.nextAfter,null)
  assert.deepEqual([page,next,last].map(p => p.documents[0].id),
    [sampleId,copy.id,receipt.id].sort())
})

test('v5 upgrades via app entry with or without the original prototype table', async t => {
  for (const prototype of [false,true]) {
    const {cell,db,call} = await setup()
    t.after(() => db.close())
    const history = cell.table('schema_migrations')
    const requests = cell.table('app_requests')
    const versions = () => db.prepare(`SELECT version,hash FROM ${history} ORDER BY version`).all()
    const fresh = versions()
    assert.deepEqual(fresh.map(r => r.version),[1,2,3,4,5,6])
    db.exec(`DELETE FROM ${history} WHERE version=6; DROP TABLE ${requests}`)
    if (prototype) db.exec(`CREATE TABLE IF NOT EXISTS ${requests} (app TEXT, nonce TEXT, digest TEXT, result TEXT, PRIMARY KEY(app,nonce));
      INSERT INTO ${requests} VALUES ('app','prior','digest','{}')`)
    const before = await pullDocuments(cell)
    assert.equal((await call('/schema')).data.pack.installed,true)
    await initializeCell(cell)
    assert.deepEqual(versions(),fresh)
    assert.deepEqual(await pullDocuments(cell),before)
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${requests} WHERE nonce='prior'`).get()!.n,Number(prototype))
    db.exec(`DROP TABLE ${requests}`)
    await assert.rejects(initializeCell(cell),/missing-migrated-structure/)
  }
})

test('account migration preserves old hashes and enforces both scope and credential format', async t => {
  const {db,env,call,token} = await setup()
  t.after(() => db.close())
  const old = 'kata_' + crypto.randomUUID().replaceAll('-','').repeat(2)
  const digest = createHash('sha256').update(old).digest('hex')
  db.exec('ALTER TABLE api_tokens DROP COLUMN app_id')
  db.prepare("INSERT INTO api_tokens(id,user_id,name,token_hash,created_at) VALUES ('old','local','legacy',?,0)").run(digest)
  db.exec(readFileSync('migrations/accounts/0005_token_app_scope.sql','utf8'))
  const auth = () => authenticateCellToken(env,'Bearer '+old)
  assert.equal((await auth())?.id,'old')
  assert.equal((await call('/schema','GET',undefined,old)).status,401)
  assert.equal((await call('/schema')).status,401)
  // A pre-migration prototype token has no trusted database scope. Reissue it.
  db.prepare("UPDATE api_tokens SET app_id=? WHERE name='POS'").run(posAppId)
  assert.equal((await call('/schema')).status,200)
  assert.equal(await authenticateCellToken(env,'Bearer '+token),undefined)
  const list = await listCellTokens(env,'local')
  assert.equal(list.find(r => r.name === 'POS')?.appId,posAppId)
  assert.equal(list.find(r => r.id === 'old')?.appId,null)
  assert.ok(!JSON.stringify(list).includes(digest))
  db.prepare("UPDATE api_tokens SET app_id=? WHERE id='old'").run(posAppId)
  assert.equal(await auth(),undefined)
})

test('token settings render both scopes in all supported languages', () => {
  for (const [locale,general,pos] of [['ko','일반 셀 토큰','POS 앱 토큰'],['en','General cell token','POS app token'],
    ['ja','通常のセルトークン','POSアプリ用トークン']] as const) {
    const html = renderToStaticMarkup(createElement(CellTokens,{accountId:'local',locale}))
    assert.ok(html.includes('<option value="">'+general+'</option>'))
    assert.ok(html.includes('<option value="'+posAppId+'">'+pos+'</option>'))
  }
})
