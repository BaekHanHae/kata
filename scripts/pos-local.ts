import { readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { fixture } from '../validation/library-fixture'
import { serveApp } from '../server/app-api'
import { createCellToken } from '../server/cell-tokens'
import type { CellEnv } from '../server/cell-storage'
import { previewCellLibraryPack, applyCellLibraryPack } from '../server/cell-library'
import { pushDocuments } from '../server/cell-documents'
import { customDocumentType } from '../src/core/custom-type'
import { packDefinition } from '../src/core/library-pack'
import pack from '../templates/library/pos.pack.json'

export async function localApp(seed = true) {
  const state = fixture()
  const {db,cell,local} = state
  const migrations = new URL('../migrations/accounts/', import.meta.url)
  for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(name, migrations), 'utf8'))
  }
  db.exec("INSERT INTO user(id,name,email,created_at,updated_at) VALUES ('local','POS','pos@example.invalid',0,0)")
  db.prepare('INSERT INTO cells VALUES (?,?,?)').run('local',cell.id,Date.now())
  // Drizzle's D1 account queries use positional rows.
  const accounts = {
    prepare(sql:string) {
      return {bind(...params:string[]) {
        const stmt = db.prepare(sql)
        return {
          async run() { return stmt.run(...params) },
          async raw() { stmt.setReturnArrays(true); return stmt.all(...params) },
        }
      }}
    },
  }
  const env: CellEnv = {LOCAL_CELLS_DB:local, ACCOUNTS_DB:accounts as never}
  const token = await createCellToken(env,'local','POS','kata-pos-prototype')
  if (seed) {
    const raw = JSON.stringify(pack)
    const preview = await previewCellLibraryPack(cell,raw)
    const {mapping} = await applyCellLibraryPack(cell,raw,preview.confirmation,'local')
    const ids = new Map(pack.examples.map(e => [e.id,crypto.randomUUID()]))
    const now = new Date().toISOString()
    const records = pack.examples.map(e => {
      const definition = packDefinition(pack.types.find(t => t.key === e.type.key)!)
      const ref = mapping.find(m => m.key === e.type.key)!
      const values = Object.fromEntries(Object.entries(e.values).map(([k,v]) =>
        [k,typeof v === 'object' ? 'doc:'+ids.get(v.example) : v]))
      return {id:ids.get(e.id),type:customDocumentType,created_at:now,updated_at:now,
        fields:{타입정의:'doc:'+ref.documentId,정의:definition,값:values}}
    })
    const results = await pushDocuments(cell,records)
    if (results.some(r => r.status !== 'inserted')) throw new Error('Failed to seed POS')
  }
  const server = createServer(async (req,res) => {
    try {
      if (!req.url?.startsWith('/api/app/v1/')) return void res.writeHead(404).end()
      const chunks:Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 262144) return void res.writeHead(413,{'Content-Type':'application/json'}).end('{"code":"too_large","field":"body"}')
        chunks.push(chunk)
      }
      const request = new Request('http://127.0.0.1'+req.url,{method:req.method,
        headers:{authorization:req.headers.authorization ?? ''},body:size ? Buffer.concat(chunks) : undefined})
      const response = await serveApp({request,env})
      res.writeHead(response.status,Object.fromEntries(response.headers))
      res.end(await response.text())
    } catch { res.writeHead(400).end('{"code":"invalid","field":"request"}') }
  })
  return {...state,env,token,server}
}
