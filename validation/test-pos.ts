import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { fixture } from './library-fixture'
import { applyCellLibraryPack, previewCellLibraryPack } from '../server/cell-library'
import { pullDocuments, pushDocuments, readDocumentLookups } from '../server/cell-documents'
import { parseLibraryPack, inspectLibraryPack } from '../src/core/library-pack'
import { latestDefinitions } from '../src/core/custom-type'
import { TypeDialog, CustomDocumentCard } from '../src/components/custom-types'
import { pendingRevisions, confirmRevisions, cacheDocuments, saveCustomDocument, searchDocuments, saveRevision, type DocumentRecord } from '../src/core/store'
import type { CloudDocument } from '../src/core/sync-documents'
import pack from '../templates/library/pos.pack.json'

function localToCloud({ id, type, fields, createdAt, updatedAt, review, typeVersion }: DocumentRecord): CloudDocument {
  return { id, type, fields, created_at: createdAt, updated_at: updatedAt, review, typeVersion }
}
function cloudToLocal({ id, type, fields, created_at, updated_at, review, typeVersion }: CloudDocument): DocumentRecord {
  return { id, type, fields, createdAt: created_at, updatedAt: updated_at, review, typeVersion }
}

test('POS pack round trip and isolated sale', async t => {
  const raw = readFileSync('templates/library/pos.pack.json', 'utf8')
  const parsed = parseLibraryPack(raw)
  assert.deepEqual(inspectLibraryPack(parsed, new Map()).evidence.issues, [])
  const fields = pack.types.flatMap(type => type.fields)
  assert.deepEqual(['ref','lookup'].map(kind => fields.filter(f => f.type === kind).length), [26,16])
  assert.equal(fields.length, 116)
  const {cell, db, counts, writes} = fixture()
  t.after(() => db.close())
  const preview = await previewCellLibraryPack(cell, raw)
  assert.equal(writes(), 0)
  const apply = () => applyCellLibraryPack(cell, raw, preview.confirmation, 'pos-test')
  assert.equal((await apply()).state, 'applied')
  assert.equal((await apply()).state, 'already-applied')
  assert.deepEqual(counts(), [1,10,10])

  const owner = crypto.randomUUID()
  const definitions = (await pullDocuments(cell)).map(cloudToLocal)
  await cacheDocuments(owner, definitions)
  const entries = latestDefinitions(definitions)
  const docs = new Map<string, DocumentRecord>()
  async function sync(record: DocumentRecord) {
    const [result] = await pushDocuments(cell, [localToCloud(record)])
    assert.equal(result.status, 'inserted', JSON.stringify(result))
  }
  for (const sample of pack.examples) {
    const entry = entries.find(e => e.definition.key === sample.type.key)!
    const html = renderToStaticMarkup(createElement(TypeDialog, {
      dialog:{current:null}, panel:{mode:'write', entry}, locale:'ko', entries, builtins:[],
      records:[...docs.values()], accountId:owner, onPanel() {}, onSaved() {},
    }))
    const values = Object.fromEntries(Object.entries(sample.values).map(([field, value]) => {
      if (typeof value !== 'object') return [field,value]
      const ref = 'doc:' + docs.get(value.example)!.id
      assert.ok(html.includes('value="' + ref + '"'))
      return [field,ref]
    }))
    const record = await saveCustomDocument(entry.record, values, owner)
    await sync(record)
    docs.set(sample.id, record)
  }
  assert.equal(docs.size, 9)
  const resolved = await readDocumentLookups(cell)
  for (const {definition} of entries) {
    const source = docs.get(definition.key)
    if (!source) continue
    const values = source.fields.값 as Record<string, string>
    for (const field of definition.fields) {
      if (!field.lookup) continue
      const {ref_field, target_field} = field.lookup
      const ref = values[ref_field]
      const target = [...docs.values()].find(d => 'doc:' + d.id === ref)
      const expected = target ? (target.fields.값 as Record<string, unknown>)[target_field] : undefined
      assert.deepEqual(resolved[source.id][field.name], ref ? {state:'value', value:expected} : {state:'empty'}, field.name)
    }
  }
  const product = docs.get('pos-product')!
  const line = docs.get('pos-line')!
  async function checkName(name: string) {
    const lookups = (await readDocumentLookups(cell))[line.id]
    assert.deepEqual(lookups.상품명표시, {state:'value', value:name})
    assert.ok(renderToStaticMarkup(createElement(CustomDocumentCard, {record:line, lookups})).includes('<dd>' + name + '</dd>'))
    const hits = await searchDocuments({words:name, conditions:[]}, owner)
    assert.ok(hits.documents.some(d => d.id === product.id))
  }
  await checkName('샘플상품')
  const snapshot = {...product.fields, 값:{...pack.examples.find(e => e.id === 'pos-product')!.values, 상품명:'변경상품'}}
  await saveRevision(product, snapshot, undefined, owner)
  const [revision] = await pendingRevisions(owner)
  await sync(revision)
  await confirmRevisions([revision], owner)
  await checkName('변경상품')
  assert.equal((line.fields.값 as Record<string, unknown>).상품명기록, '샘플상품')
})
