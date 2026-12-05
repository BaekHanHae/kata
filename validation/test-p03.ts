import { profileStep } from './cpu-profile-probe'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import sample from '../templates/library/dev-project-kanban.pack.json'
import { applyCellLibraryPack, previewCellLibraryPack } from '../server/cell-library'
import { initializeCell, openCell } from '../server/cell-storage'
import { PackIssue } from '../src/core/library-pack'

function fixture() {
  const db = new DatabaseSync(':memory:')
  let writes = 0
  let stopAfter: number | undefined
  const cell = openCell({ LOCAL_CELLS_DB: {
    prepare(sql: string) { return { bind: (...params: string[]) => ({ sql, params }) } as never },
    async batch(input: unknown[]) {
      const rows = input as { sql: string; params: string[] }[]
      if (rows.some(row => !/^SELECT/i.test(row.sql))) writes++
      db.exec('BEGIN')
      try {
        const result = rows.map(({ sql, params }) => {
          if (/^SELECT/i.test(sql)) return { success: true, results: db.prepare(sql).all(...params) }
          if (stopAfter !== undefined && stopAfter-- === 0) {
            stopAfter = undefined
            throw new Error('fixture interruption')
          }
          return { success: true, meta: { changes: Number(db.prepare(sql).run(...params).changes) } }
        })
        db.exec('COMMIT')
        return result
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
  } }, 'local_' + '4'.repeat(48))
  const counts = () => ['library_packs', 'documents', 'index_values'].map(table =>
    db.prepare(`SELECT count(*) AS count FROM ${cell.id}_${table}`).get()?.count)
  return { db, cell, counts, writes: () => writes, interrupt: () => { stopAfter = 3 } }
}

const serialize = (pack: unknown = sample) => JSON.stringify(pack)
const changed = (edit: (pack: typeof sample) => void) => {
  const pack = structuredClone(sample)
  edit(pack)
  return serialize(pack)
}
const issue = (path: string, code: string) => (error: unknown) => error instanceof PackIssue
  && error.path === path && error.code === code

test('preview keeps both types, chain and all five examples without writes; apply is idempotent', async () => {
  const { cell, db, counts, writes } = fixture()
  const preview = await profileStep('library preview', () => previewCellLibraryPack(cell, serialize()))
  assert.equal(writes(), 0)
  assert.deepEqual(preview.pack, sample)
  assert.equal(preview.fileHash, createHash('sha256').update(serialize()).digest('hex'))
  assert.equal(preview.mapping.length, 2)
  assert.equal(preview.evidence.registration, 'draft')
  assert.equal(preview.evidence.simulation, 'not-run')
  assert.deepEqual(preview.evidence.issues, [])
  const applied = await profileStep('library apply', () => applyCellLibraryPack(cell, serialize(), preview.confirmation, 'fixture-user'))
  assert.equal(applied.state, 'applied')
  assert.deepEqual(counts(), [1, 2, 2])
  const again = await applyCellLibraryPack(cell, serialize(sample) + '\n', preview.confirmation, 'fixture-user')
  assert.equal(again.state, 'already-applied')
  assert.deepEqual(again.mapping, applied.mapping)
  assert.deepEqual(counts(), [1, 2, 2])
  db.close()
})

test('all six integrity cases return the original JSON pointer with no partial import', async () => {
  const { cell, db, counts, writes } = fixture()
  const preview = await previewCellLibraryPack(cell, serialize())
  await applyCellLibraryPack(cell, serialize(), preview.confirmation, 'fixture-user')
  const baseline = writes()
  const cases = [
    [changed(p => { p.version = 'latest' }), '/version', 'exact-version'],
    [changed(p => { p.id = 'missing-ref'; p.chains[0].steps[1].inputs[0].id = 'missing' }), '/chains/0/steps/1/inputs/0/id', 'missing-reference'],
    [changed(p => {
      p.id = 'bad-approver'
      Object.assign(p.chains[0].steps[1], { approval: {
        kind: 'external', role: 'board-user', evidence: '프로젝트', field: '상태', accept: '완료', reject: '보류',
      } })
    }), '/chains/0/steps/1/approval/role', 'approval-role'],
    [changed(p => {
      p.id = 'bad-transition'
      p.chains[0].statusRules[0].transitions[0].from = ['완료']
      p.chains[0].statusRules[0].transitions[0].to = ['완료']
    }), '/chains/0/statusRules/0/transitions/0', 'empty-transition'],
    [changed(p => {
      p.id = 'bad-skin'
      Object.assign(p, { skins: [{
        id: 'test-skin', version: '1.0.0', name: 'Skin', output: 'pdf', targetType: p.examples[0].type,
        bindings: [{ id: 'title', kind: 'field', name: '없는 칸', valueType: 'word' }], layout: { blocks: [{ binding: 'title' }] },
      }] })
    }), '/skins/0/bindings/0/name', 'unknown-field'],
    [changed(p => { p.name = 'Changed content at same version' }), '/version', 'release-conflict'],
  ] as const
  for (const [text, at, code] of cases) {
    await assert.rejects(previewCellLibraryPack(cell, text), issue(at, code))
    await assert.rejects(applyCellLibraryPack(cell, text, preview.confirmation, 'fixture-user'), issue(at, code))
  }
  assert.equal(writes(), baseline)
  assert.deepEqual(counts(), [1, 2, 2])
  db.close()
})

test('a mid-apply interruption rolls back receipt, mapping, definitions and index together', async () => {
  const { cell, db, counts, interrupt } = fixture()
  await initializeCell(cell)
  const preview = await previewCellLibraryPack(cell, serialize())
  interrupt()
  await assert.rejects(applyCellLibraryPack(cell, serialize(), preview.confirmation, 'fixture-user'), /fixture interruption/)
  assert.deepEqual(counts(), [0, 0, 0])
  assert.equal((await previewCellLibraryPack(cell, serialize())).confirmation, preview.confirmation)
  const parallel = await Promise.all([
    applyCellLibraryPack(cell, serialize(), preview.confirmation, 'fixture-user'),
    applyCellLibraryPack(cell, serialize(), preview.confirmation, 'fixture-user'),
  ])
  assert.deepEqual(parallel.map(value => value.state).sort(), ['already-applied', 'applied'])
  assert.deepEqual(counts(), [1, 2, 2])
  db.close()
})

test('fixed dependencies resolve and absent registration evidence remains draft', async () => {
  const { cell, db, writes } = fixture()
  const incomplete = changed(p => {
    p.id = 'dependent'
    p.dependencies = [{ id: sample.id, version: sample.version }] as never
    p.types = []
    p.examples = []
    p.sources = []
    p.claims = []
    for (const step of p.chains[0].steps) Object.assign(step.outputType, {
      scope: 'dependency', pack: { id: sample.id, version: sample.version },
    })
  })
  await assert.rejects(previewCellLibraryPack(cell, incomplete), issue('/dependencies/0', 'missing-dependency'))
  assert.equal(writes(), 0)
  const preview = await previewCellLibraryPack(cell, serialize())
  await applyCellLibraryPack(cell, serialize(), preview.confirmation, 'fixture-user')
  const draft = await previewCellLibraryPack(cell, incomplete)
  assert.equal(draft.dependencies[0].contentHash, preview.contentHash)
  assert.equal(draft.evidence.sources, 0)
  assert.equal(draft.evidence.claims, 0)
  assert.equal(draft.evidence.registration, 'draft')
  await applyCellLibraryPack(cell, incomplete, draft.confirmation, 'fixture-user')
  await assert.rejects(previewCellLibraryPack(cell, serialize().replace('"formatVersion":1', '"formatVersion":1,"formatVersion":1')),
    issue('/formatVersion', 'duplicate-key'))
  db.close()
})

test('existing definitions keep their IDs and stale previews cannot adopt a changed mapping', async () => {
  const { cell, db, counts } = fixture()
  await initializeCell(cell)
  const { confirmation } = await previewCellLibraryPack(cell, serialize())
  const { refTargets: _, ...definition } = sample.types[0]
  db.prepare(`INSERT INTO ${cell.table('documents')} VALUES ('existing', '사용자 정의 타입', 1, ?, 'fixture', 'fixture')`)
    .run(JSON.stringify({ 정의: definition }))
  await assert.rejects(applyCellLibraryPack(cell, serialize(), confirmation, 'fixture-user'), issue('/', 'stale-preview'))
  const updated = await previewCellLibraryPack(cell, serialize())
  assert.equal(updated.mapping[0].documentId, 'existing')
  assert.equal(updated.mapping[0].reuse, true)
  await applyCellLibraryPack(cell, serialize(), updated.confirmation, 'fixture-user')
  assert.deepEqual(counts(), [1, 2, 1])
  const conflict = changed(p => { p.id = 'collision'; p.types[0].name = '다른 정의' })
  await assert.rejects(previewCellLibraryPack(cell, conflict), issue('/types/0/revision', 'type-version-conflict'))
  db.close()
})

test('a valid external approval and skin bind to the exact declared evidence and field', async () => {
  const { cell, db } = fixture()
  const text = changed(p => {
    p.id = 'approved-skin'
    const chain = p.chains[0]
    const projectType = chain.steps[0].outputType
    Object.assign(chain, {
      roles: [...chain.roles, { id: 'authority', name: 'Authority', kind: 'external-authority' }],
      externalInputs: [{ id: 'decision', role: 'authority', type: projectType }],
      skins: [{ id: 'project-title', version: '1.0.0' }],
    })
    Object.assign(chain.steps[1], {
      inputs: [{ source: 'external', id: 'decision', field: '프로젝트' }],
      approval: { kind: 'external', role: 'authority', evidence: '프로젝트', field: '상태', accept: '완료', reject: '보류' },
    })
    Object.assign(p, { skins: [{
      id: 'project-title', name: 'Project title', version: '1.0.0', output: 'pdf', targetType: projectType,
      bindings: [{ id: 'heading', kind: 'field', name: '이름', valueType: 'word' }],
      layout: { blocks: [{ binding: 'heading' }] },
    }] })
  })
  assert.equal((await previewCellLibraryPack(cell, text)).state, 'ready')
  await assert.rejects(previewCellLibraryPack(cell, text.replace('"accept":"완료"', '"accept":"승인"')),
    issue('/chains/0/steps/1/approval/accept', 'status-value'))
  await assert.rejects(previewCellLibraryPack(cell, text.replace('"binding":"heading"', '"binding":"missing"')),
    issue('/skins/0/layout/blocks/0/binding', 'unknown-binding'))
  db.close()
})
