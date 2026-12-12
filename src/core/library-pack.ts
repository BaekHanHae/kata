import { definitionError, type CustomDefinition } from './custom-type'
import { lookupTargetField } from './lookup'
import { resolvePackCoreType } from './library-type-ref'
import { validate, type Field } from './validator'

type ObjectValue = Record<string, unknown>
type Entry = { value: ObjectValue; path: string }
export const packByteLimit = 256 * 1024
export class PackIssue extends Error {
  constructor(readonly path: string, readonly code: string) { super(`${path || '/'}: ${code}`) }
}
export function bad(path: string, code: string): never { throw new PackIssue(path || '/', code) }

const pointer = (key: string) => key.replaceAll('~', '~0').replaceAll('/', '~1')
function object(input: unknown, path: string, keys?: string) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) bad(path, 'object')
  const value = input as ObjectValue
  if (keys) {
    const expected = keys.split(' ')
    for (const key of Object.keys(value)) if (!expected.includes(key)) bad(`${path}/${pointer(key)}`, 'unknown-key')
    for (const key of expected) if (!Object.hasOwn(value, key)) bad(`${path}/${key}`, 'required')
  }
  return value
}
function list(input: unknown, path: string, minimum = 0): unknown[] {
  if (!Array.isArray(input) || input.length < minimum) bad(path, 'array')
  return input
}
function string(input: unknown, path: string, pattern?: RegExp) {
  if (typeof input !== 'string' || !input.trim() || (pattern && !pattern.test(input))) bad(path, 'string')
  return input
}
const idPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/
const versionPattern = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/
const stableKey = /^[a-zA-Z0-9_-]{1,128}$/
function pin(input: unknown, path: string) {
  if (typeof input !== 'string' || !versionPattern.test(input)) bad(path, 'exact-version')
  return input
}
function revision(input: unknown, path: string) {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < 1) bad(path, 'exact-version')
  return input
}
function identity(value: ObjectValue, path: string) {
  return { id: string(value.id, path + '/id', idPattern), version: pin(value.version, path + '/version') }
}
export const packKey = (id: string, version: string) => `${id}@${version}`

function entries(input: unknown, path: string, keys: string, identifier = 'id', minimum = 0) {
  const found = new Map<string, Entry>()
  list(input, path, minimum).forEach((item, index) => {
    const at = `${path}/${index}`
    const value = object(item, at, keys)
    const id = string(value[identifier], at + '/' + identifier, identifier === 'key' ? stableKey : idPattern)
    if (found.has(id)) bad(at + '/' + identifier, 'duplicate')
    found.set(id, { value, path: at })
  })
  return found
}

function checkJsonKeys(text: string) {
  // JSON.parse already checked token syntax. Scan quoted keys before duplicate keys
  // discarded by JSON.parse can be mistaken for an unambiguous definition.
  const stack: { path: string; object: boolean; keys: Set<string>; key?: string; next: number }[] = []
  const tokens = /"(?:[^"\\]|\\.)*"\s*:?|[{}\[\],]|[^\s{}\[\],":]+/gs
  for (const match of text.matchAll(tokens)) {
    const token = match[0].trimEnd()
    const parent = stack.at(-1)
    const path = parent ? `${parent.path}/${parent.object ? pointer(parent.key ?? '') : parent.next}` : ''
    if (token === '{' || token === '[') {
      if (stack.length >= 64) bad(path, 'depth')
      stack.push({ path, object: token === '{', keys: new Set(), next: 0 })
    } else if (token === '}' || token === ']') stack.pop()
    else if (token === ',' && parent && !parent.object) parent.next++
    else if (parent?.object && token.startsWith('"') && token.endsWith(':')) {
      const key: string = JSON.parse(token.slice(0, -1))
      if (parent.keys.has(key)) bad(`${parent.path}/${pointer(key)}`, 'duplicate-key')
      parent.keys.add(key)
      parent.key = key
    }
  }
}

export function parseLibraryPack(text: string) {
  if (new TextEncoder().encode(text).length > packByteLimit) bad('/', 'size')
  let input: unknown
  try { input = JSON.parse(text) } catch { bad('/', 'json') }
  checkJsonKeys(text)
  return readPack(input)
}

function readPack(input: unknown) {
  const value = object(input, '', 'format formatVersion id version name dependencies types chains skins examples sources claims')
  if (value.format !== 'kata-library-pack') bad('/format', 'format')
  if (value.formatVersion !== 1) bad('/formatVersion', 'format')
  const { id, version } = identity(value, '')
  const name = string(value.name, '/name')
  const dependencies = entries(value.dependencies, '/dependencies', 'id version')
  for (const entry of dependencies.values()) pin(entry.value.version, entry.path + '/version')
  const types = entries(value.types, '/types', 'key revision name fields refTargets', 'key')
  const names = new Set<string>()
  for (const { value: type, path } of types.values()) {
    const { key, revision: rev, name, fields, refTargets } = type
    revision(rev, path + '/revision')
    const normalized = string(name, path + '/name').normalize('NFKC').toLowerCase()
    if (names.has(normalized)) bad(path + '/name', 'duplicate')
    names.add(normalized)
    for (const [index, field] of list(fields, path + '/fields', 1).entries()) {
      const at = `${path}/fields/${index}`
      const entry = object(field, at)
      const extra = entry.type === 'status' ? ' values' : entry.type === 'lookup' ? ' lookup' : ''
      object(field, at, 'name type required' + extra + (Object.hasOwn(entry, 'glass') ? ' glass' : ''))
      if (entry.type === 'lookup') object(entry.lookup, at + '/lookup', 'ref_field target_type target_field')
    }
    const problem = definitionError({ key, revision: rev, name, fields }, undefined, true)
    if (problem) bad(path + (problem === 'name' ? '/name' : '/fields'), ['name', 'field', 'choices'].includes(problem) ? 'type-definition' : problem)
    const targets = object(refTargets, path + '/refTargets')
    const refNames = (fields as Field[]).filter(field => field.type === 'ref').map(field => field.name)
    for (const field of new Set([...Object.keys(targets), ...refNames])) {
      if (!refNames.includes(field) || !Object.hasOwn(targets, field)) bad(path + '/refTargets/' + pointer(field), 'reference')
    }
  }
  const chains = entries(value.chains, '/chains', 'id version name roles externalInputs steps statusRules skins')
  const skins = entries(value.skins, '/skins', 'id version name targetType output bindings layout')
  if (!(types.size || chains.size || skins.size)) bad('/', 'empty-pack')
  const examples = entries(value.examples, '/examples', 'id synthetic type values')
  const sources = entries(value.sources, '/sources', 'id kind location selector')
  const claims = entries(value.claims, '/claims', 'id pointers statement sourceIds status')
  return { value, id, version, name, dependencies, types, chains, skins, examples, sources, claims }
}

export type LibraryPack = ReturnType<typeof readPack>
type Resolved = { key: string; typeName: string; type_version?: number; fields: readonly Field[]; pack?: LibraryPack; type?: Entry }

function cycle(graph: Map<string, { to: string; path: string }[]>) {
  const active = new Set<string>(), seen = new Set<string>()
  function visit(id: string, path: string) {
    if (active.size >= 256) bad(path, 'graph-depth')
    if (active.has(id)) bad(path, 'cycle')
    if (seen.has(id)) return
    active.add(id)
    for (const edge of graph.get(id) ?? []) visit(edge.to, edge.path)
    active.delete(id)
    seen.add(id)
  }
  for (const id of graph.keys()) visit(id, '')
}

export function inspectLibraryPack(pack: LibraryPack, installed: ReadonlyMap<string, LibraryPack>) {
  const requested = new Map<string, string>()
  const graph = new Map<string, { to: string; path: string }[]>()
  function walk(current: LibraryPack, path: string) {
    const key = packKey(current.id, current.version)
    if (graph.has(key)) return
    const edges: { to: string; path: string }[] = []
    graph.set(key, edges)
    requested.set(current.id, current.version)
    for (const [id, dep] of current.dependencies) {
      const at = path + dep.path
      const version = dep.value.version as string
      const to = packKey(id, version)
      if (requested.has(id) && requested.get(id) !== version) bad(at + '/version', 'dependency-version-conflict')
      const target = to === packKey(pack.id, pack.version) ? pack : installed.get(to)
      if (!target) bad(at, 'missing-dependency')
      edges.push({ to, path: at })
      walk(target, at)
    }
  }
  walk(pack, '')
  cycle(graph)

  function resolve(input: unknown, path: string, from = pack): Resolved {
    const scope = object(input, path).scope
    if (scope === 'core') {
      const ref = object(input, path, 'scope typeName typeVersion')
      revision(ref.typeVersion, path + '/typeVersion')
      const schema = resolvePackCoreType(ref)
      if (!schema) bad(path, 'unknown-type')
      return { key: `core:${schema.type_name}@${schema.type_version}`, typeName: schema.type_name, type_version: schema.type_version, fields: schema.fields }
    }
    if (scope !== 'local' && scope !== 'dependency') bad(path + '/scope', 'type-scope')
    const ref = object(input, path, scope === 'local' ? 'scope key revision' : 'scope pack key revision')
    const key = string(ref.key, path + '/key', stableKey)
    const rev = revision(ref.revision, path + '/revision')
    let target = from
    if (scope === 'dependency') {
      const dep = identity(object(ref.pack, path + '/pack', 'id version'), path + '/pack')
      if (from.dependencies.get(dep.id)?.value.version !== dep.version) bad(path + '/pack', 'undeclared-dependency')
      target = installed.get(packKey(dep.id, dep.version))!
    }
    const type = target.types.get(key)
    if (!type || type.value.revision !== rev) bad(path, 'unknown-type')
    return { key: `${packKey(target.id, target.version)}:${key}@${rev}`, typeName: key, fields: type.value.fields as Field[], pack: target, type }
  }

  function accepts(owner: Resolved, field: string, target: Resolved, path: string) {
    if (owner.fields.find(item => item.name === field)?.type !== 'ref') bad(path, 'reference-field')
    const declared = (owner.type?.value.refTargets as ObjectValue | undefined)?.[field]
    const builtinTarget = owner.key.startsWith('core:청구서@')
      ? (['근거견적', '거래근거'].includes(field) ? '견적서' : undefined) : undefined
    const matches = declared ? resolve(declared, path, owner.pack).key === target.key
      : builtinTarget && target.key.startsWith(`core:${builtinTarget}@`)
    if (!matches) bad(path, 'reference-target')
  }

  for (const { value, path } of pack.types.values()) {
    const targets = new Map(Object.entries(value.refTargets as ObjectValue)
      .map(([name, target]) => [name, resolve(target, path + '/refTargets/' + pointer(name))]))
    for (const [index, field] of (value.fields as Field[]).entries()) {
      if (field.type !== 'lookup' || !field.lookup) continue
      const { ref_field, target_type, target_field } = field.lookup
      const target = targets.get(ref_field)
      if (target?.typeName !== target_type || !lookupTargetField(target_type, target_field, target)) {
        bad(`${path}/fields/${index}/lookup`, `“${ref_field}” 참조 대상에 가져올 칸 “${target_field}”이(가) 없습니다.`)
      }
    }
  }
  for (const { value, path } of pack.skins.values()) inspectSkin(value, path, resolve(value.targetType, path + '/targetType'))
  for (const { value, path } of pack.chains.values()) inspectChain(value, path, pack.skins, resolve, accepts)

  const seeds = new Map([...pack.examples].map(([id, { value, path }]) => [id, resolve(value.type, path + '/type')]))
  for (const [id, { value, path }] of pack.examples) {
    if (value.synthetic !== true) bad(path + '/synthetic', 'synthetic-required')
    const schema = seeds.get(id)!
    const values = object(value.values, path + '/values')
    const candidates = Object.fromEntries(Object.entries(values).map(([field, value]) => {
      const at = path + '/values/' + pointer(field)
      const definition = schema.fields.find(item => item.name === field)
      if (!definition) bad(at, 'unknown-field')
      if (definition.type === 'lookup') bad(at, 'Lookup fields are read-only')
      if (definition.type !== 'ref') return [field, value]
      const example = object(value, at, 'example')
      const key = string(example.example, at + '/example', idPattern)
      const target = seeds.get(key)
      if (!target) bad(at + '/example', 'missing-example')
      accepts(schema, field, target, at)
      return [field, `doc:${key}`]
    }))
    const [issue] = validate(schema.fields, candidates)
    if (issue) bad(path + '/values/' + pointer(issue.field.name), issue.code)
  }
  const evidence = inspectSources(pack)
  return { dependencies: [...requested].filter(([id]) => id !== pack.id).map(([id, version]) => ({ id, version })), evidence }
}

type Resolver = (input: unknown, path: string) => Resolved
type Accept = (owner: Resolved, field: string, target: Resolved, path: string) => void

function inspectSkin(value: ObjectValue, path: string, type: Resolved) {
  pin(value.version, path + '/version')
  string(value.name, path + '/name')
  string(value.output, path + '/output', /^(pdf|print|mail|share)$/)
  const bindings = entries(value.bindings, path + '/bindings', 'id kind name valueType')
  for (const entry of bindings.values()) {
    if (entry.value.kind !== 'field') bad(entry.path + '/kind', 'unsupported-computed-binding')
    const field = type.fields.find(item => item.name === entry.value.name)
    if (!field) bad(entry.path + '/name', 'unknown-field')
    if (entry.value.valueType !== field.type) bad(entry.path + '/valueType', 'binding-type')
  }
  const layout = object(value.layout, path + '/layout', 'blocks')
  list(layout.blocks, path + '/layout/blocks', 1).forEach((block, index) => {
    const at = `${path}/layout/blocks/${index}`
    if (Object.hasOwn(object(block, at), 'text')) {
      string(object(block, at, 'text').text, at + '/text')
    } else if (!bindings.has(string(object(block, at, 'binding').binding, at + '/binding', idPattern))) {
      bad(at + '/binding', 'unknown-binding')
    }
  })
}

function inspectChain(chain: ObjectValue, path: string, packSkins: Map<string, Entry>, resolve: Resolver, accepts: Accept) {
  pin(chain.version, path + '/version')
  string(chain.name, path + '/name')
  const roles = entries(chain.roles, path + '/roles', 'id name kind')
  const steps = entries(chain.steps, path + '/steps', 'id sender recipient outputType inputs approval', 'id', 1)
  const external = entries(chain.externalInputs, path + '/externalInputs', 'id role type')
  const rules = entries(chain.statusRules, path + '/statusRules', 'id step field initial transitions')
  const skins = entries(chain.skins, path + '/skins', 'id version')
  for (const [id, entry] of skins) {
    const version = pin(entry.value.version, entry.path + '/version')
    if (packSkins.get(id)?.value.version !== version) bad(entry.path, 'unknown-skin')
  }
  function role(input: unknown, at: string) {
    const id = string(input, at, idPattern)
    const entry = roles.get(id)
    if (!entry) bad(at, 'unknown-role')
    return entry.value.kind
  }
  for (const entry of roles.values()) {
    string(entry.value.name, entry.path + '/name')
    string(entry.value.kind, entry.path + '/kind', /^(human|external-authority)$/)
  }
  const stepTypes = new Map([...steps].map(([id, entry]) => [id, resolve(entry.value.outputType, entry.path + '/outputType')]))
  const externalTypes = new Map([...external].map(([id, entry]) => {
    role(entry.value.role, entry.path + '/role')
    return [id, resolve(entry.value.type, entry.path + '/type')]
  }))
  const refsByStep = new Map<string, Map<string, { target: Resolved; authority?: unknown }>>()
  const graph = new Map<string, { to: string; path: string }[]>()
  function approval(input: unknown, at: string, step: string) {
    if (input === null) return
    const value = object(input, at, 'kind role evidence field accept reject')
    const kind = string(value.kind, at + '/kind', /^(internal|external)$/)
    const actor = role(value.role, at + '/role')
    if (actor !== (kind === 'external' ? 'external-authority' : 'human')) bad(at + '/role', 'approval-role')
    const evidence = refsByStep.get(step)?.get(string(value.evidence, at + '/evidence'))
    if (!evidence || kind === 'external' && evidence.authority !== value.role
      || kind === 'internal' && evidence.authority !== undefined && role(evidence.authority, at + '/evidence') === 'external-authority') {
      bad(at + '/evidence', 'approval-evidence')
    }
    const field = evidence.target.fields.find(item => item.name === value.field && item.type === 'status')
    if (!field) bad(at + '/field', 'status-field')
    for (const name of ['accept', 'reject']) if (!field.values?.includes(value[name] as string)) bad(at + '/' + name, 'status-value')
    if (value.accept === value.reject) bad(at + '/reject', 'approval-conflict')
  }
  for (const [id, entry] of steps) {
    const { value, path: at } = entry
    role(value.sender, at + '/sender')
    role(value.recipient, at + '/recipient')
    const refs = new Map<string, { target: Resolved; authority?: unknown }>()
    const edges: { to: string; path: string }[] = []
    for (const [index, input] of list(value.inputs, at + '/inputs').entries()) {
      const location = `${at}/inputs/${index}`
      const ref = object(input, location, 'source id field')
      const source = string(ref.source, location + '/source', /^(external|step)$/)
      const key = string(ref.id, location + '/id', idPattern)
      const field = string(ref.field, location + '/field')
      if (refs.has(field)) bad(location + '/field', 'duplicate')
      const target = (source === 'step' ? stepTypes : externalTypes).get(key)
      if (!target) bad(location + '/id', 'missing-reference')
      accepts(stepTypes.get(id)!, field, target, location + '/field')
      refs.set(field, { target, authority: source === 'external' ? external.get(key)?.value.role : undefined })
      if (source === 'step') edges.push({ to: key, path: location + '/id' })
    }
    refsByStep.set(id, refs)
    graph.set(id, edges)
    approval(value.approval, at + '/approval', id)
  }
  cycle(graph)
  const ruled = new Set<string>()
  for (const { value, path: at } of rules.values()) {
    const step = string(value.step, at + '/step', idPattern)
    if (!steps.has(step)) bad(at + '/step', 'missing-reference')
    const field = stepTypes.get(step)!.fields.find(f => f.name === value.field && f.type === 'status')
    if (!field) bad(at + '/field', 'status-field')
    const ruleKey = JSON.stringify([step, field.name])
    if (ruled.has(ruleKey)) bad(at + '/field', 'duplicate-rule')
    ruled.add(ruleKey)
    function states(input: unknown, at: string) {
      const values = list(input, at, 1).map((state, index) => {
        if (!field!.values?.includes(state as string)) bad(`${at}/${index}`, 'status-value')
        return state as string
      })
      if (new Set(values).size !== values.length) bad(at, 'duplicate')
      return values
    }
    const reachable = new Set(states(value.initial, at + '/initial'))
    const pairs = new Map<string, { from: string; to: string; path: string }>()
    for (const [index, transition] of list(value.transitions, at + '/transitions').entries()) {
      const location = `${at}/transitions/${index}`
      const rule = object(transition, location, 'from to actor approval')
      role(rule.actor, location + '/actor')
      approval(rule.approval, location + '/approval', step)
      const from = states(rule.from, location + '/from'), to = states(rule.to, location + '/to')
      let count = 0
      for (const start of from) for (const end of to) {
        if (start === end) continue
        if (pairs.size >= 50_000) bad(location, 'transition-limit')
        const key = JSON.stringify([start, end])
        if (pairs.has(key)) bad(location, 'overlapping-transition')
        pairs.set(key, { from: start, to: end, path: location })
        count++
      }
      if (!count) bad(location, 'empty-transition')
    }
    for (let changed = true; changed;) {
      changed = false
      for (const pair of pairs.values()) if (reachable.has(pair.from) && !reachable.has(pair.to)) {
        reachable.add(pair.to)
        changed = true
      }
    }
    for (const pair of pairs.values()) if (!reachable.has(pair.from)) bad(pair.path + '/from', 'unreachable-transition')
  }
}

function inspectSources(pack: LibraryPack) {
  const issues: { path: string; code: string }[] = []
  function check(run: () => void) {
    try { run() } catch (error) { if (error instanceof PackIssue) issues.push({ path: error.path, code: error.code }); else throw error }
  }
  for (const { value, path } of pack.sources.values()) check(() => {
    const kind = string(value.kind, path + '/kind', /^(repository|public|synthetic-setting)$/)
    string(value.selector, path + '/selector')
    const at = path + '/location'
    if (kind === 'public' || kind === 'synthetic-setting' && Object.hasOwn(object(value.location, at), 'url')) {
      const location = object(value.location, at, 'url checkedAt')
      string(location.url, at + '/url', /^https?:\/\/[^\s/]+/)
      const time = string(location.checkedAt, at + '/checkedAt')
      if (!Number.isFinite(Date.parse(time))) bad(at + '/checkedAt', 'date')
    } else {
      const location = object(value.location, at, 'path commit')
      string(location.path, at + '/path')
      string(location.commit, at + '/commit', /^[a-f\d]{40}$/i)
    }
  })
  for (const { value, path } of pack.claims.values()) check(() => {
    string(value.statement, path + '/statement')
    const status = string(value.status, path + '/status', /^(verified|unverified)$/)
    for (const [index, candidate] of list(value.pointers, path + '/pointers', 1).entries()) {
      const at = path + '/pointers/' + index
      const ref = string(candidate, at, /^\/(?:[^~]|~[01])*$/)
      let node: unknown = pack.value
      for (const segment of ref.slice(1).split('/')) {
        const key = segment.replaceAll('~1', '/').replaceAll('~0', '~')
        if (!node || typeof node !== 'object' || !Object.hasOwn(node, key)) bad(at, 'missing-pointer')
        node = (node as ObjectValue)[key]
      }
    }
    for (const [index, source] of list(value.sourceIds, path + '/sourceIds', status === 'verified' ? 1 : 0).entries()) {
      if (typeof source !== 'string' || !pack.sources.has(source)) bad(path + '/sourceIds/' + index, 'missing-source')
    }
  })
  return { sources: pack.sources.size, claims: pack.claims.size, issues, registration: 'draft' as const, simulation: 'not-run' as const }
}

export function packDefinition(value: ObjectValue): CustomDefinition {
  return { key: value.key as string, revision: value.revision as number, name: value.name as string, fields: value.fields as CustomDefinition['fields'] }
}
