import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const read = file => readFileSync(join(homedir(), 'dev/kata-templates/pos', file), 'utf8')
const template = JSON.parse(read('template.json'))
const { records } = JSON.parse(read('sample.json'))
const readme = read('README.md')
const keys = { 매장:'store', 계산대:'register', 직원:'employee', 상품:'product', 계산대근무:'shift',
  영수증:'receipt', 영수증명세:'line', 결제:'payment', 현금입출금:'cash', 활동기록:'activity' }
const local = name => {
  assert.ok(keys[name], name)
  return { scope:'local', key:'pos-' + keys[name], revision:1 }
}
const types = template.types.map(({name, fields}) => {
  const refTargets = {}
  function reference(name, target, required) {
    refTargets[name] = local(target)
    return {name, type:'ref', required}
  }
  const converted = fields.flatMap(({name, type, required = false, options, target, targets, ref_field, target_field}) => {
    if (targets) return targets.map(t => reference(name + '-' + t, t, false))
    if (type === 'reference') return reference(name, target, required)
    if (type === 'lookup') {
      const target_type = local(fields.find(f => f.name === ref_field).target).key
      return {name, type, required, lookup:{ref_field, target_type, target_field}}
    }
    if (type === 'select') return {name, type:'status', required, values:options}
    if (type === 'text' && !['주소','사유','비고'].includes(name)) type = 'word'
    return {name, type, required}
  })
  return {key:local(name).key, revision:1, name, fields:converted, refTargets}
})

// This source has exactly one example per business type. Refuse ambiguous joins.
const rows = new Map(types.filter(t => t.name !== '활동기록').map(t => {
  assert.equal(records[t.name].length, 1)
  return [t.key, records[t.name][0]]
}))
const examples = types.filter(t => rows.has(t.key)).map(({key, name, refTargets}) => {
  const values = {...rows.get(key)}
  for (const [field, target] of Object.entries(refTargets)) {
    if (field in values) assert.ok(Object.values(rows.get(target.key)).includes(values[field]), field)
    else if (field !== '계산대근무' || !['영수증','현금입출금'].includes(name)) continue
    values[field] = {example:target.key}
  }
  return {id:key, synthetic:true, type:local(name), values}
})
const checkedAt = readme.match(/조사일 (\d{4}-\d\d-\d\d)/)[1]
const sources = [...readme.matchAll(/^\d+\. (.+) —\s+(https:\/\/\S+)/gm)].map(([,selector,url], i) =>
  ({id:'source-' + (i+1), kind:'public', location:{url, checkedAt}, selector}))
assert.equal(sources.length, 4)
const claims = [{id:'sales', pointers:['영수증','영수증명세','결제'].map(name => '/types/' + types.findIndex(t => t.name === name)),
  statement:'The POS README cites separate sales, line items and payments as design precedents.',
  sourceIds:sources.map(s => s.id), status:'unverified'}]
const pack = {format:'kata-library-pack', formatVersion:1, id:'pos', version:'1.0.0', name:template.description,
  dependencies:[], types, chains:[], skins:[], examples, sources, claims}
writeFileSync(new URL('../templates/library/pos.pack.json', import.meta.url), JSON.stringify(pack,null,2)+'\n')
