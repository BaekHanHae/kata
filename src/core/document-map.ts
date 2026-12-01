import type { DocumentRecord } from './store'
import { documentRefs } from './sync-documents'
import { editableValues } from './revision'

export type MapPoint = { x: number; y: number }
export type MapEdge = { from: string; to: string }
type MapNode = MapPoint & { id: string; isolated: boolean }

function bodyLinks(value: unknown): string[] {
  if (typeof value === 'string') {
    return [...value.matchAll(/(?<![\w:/])doc:([a-zA-Z0-9_-]{1,128})(?![\w-])/gu)].map(match => match[1])
  }
  if (value && typeof value === 'object') return Object.values(value).flatMap(bodyLinks)
  return []
}

export function mapEdges(records: DocumentRecord[]): MapEdge[] {
  const ids = new Set(records.map(record => record.id))
  return records.flatMap(({ id, type, fields }) => {
    const targets = new Set([
      ...documentRefs(type, fields).map(ref => ref.to),
      ...bodyLinks(editableValues(type, fields)),
    ])
    return [...targets].filter(to => ids.has(to)).sort().map(to => ({ from: id, to }))
  })
}

const columnGap = 160
const rowGap = 91
const inset = 88

export function layoutDocumentMap(records: DocumentRecord[]) {
  const sorted = [...records].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const edges = mapEdges(sorted)
  const adjacent = new Map(sorted.map(({ id }) => [id, new Set<string>()]))
  for (const { from, to } of edges) {
    adjacent.get(from)?.add(to)
    adjacent.get(to)?.add(from)
  }
  const ranked = [...adjacent].sort((a, b) => b[1].size - a[1].size)
  const visited = new Set<string>()
  const nodes: MapNode[] = []
  let columns = 0
  let rows = 0
  for (const [root, neighbors] of ranked) {
    if (!neighbors.size || visited.has(root)) continue
    const component = [root]
    visited.add(root)
    for (const id of component) {
      for (const near of [...adjacent.get(id)!].sort()) {
        if (visited.has(near)) continue
        visited.add(near)
        component.push(near)
      }
    }
    const span = Math.min(5, Math.ceil(Math.sqrt(component.length)))
    columns = Math.max(columns, span)
    // Fan short stars out around the hub so a direct edge never crosses another leaf.
    if (component.length >= 4 && component.length <= 6 && neighbors.size === component.length - 1
      && component.slice(1).every(id => adjacent.get(id)?.size === 1)) {
      const center = { x: inset + columnGap, y: inset + rows * rowGap + 77 }
      nodes.push({ id: root, ...center, isolated: false })
      component.slice(1).forEach((id, index) => {
        const angle = -Math.PI / 4 + index * 2 * Math.PI / neighbors.size
        nodes.push({ id, isolated: false,
          x: Math.round(center.x + 150 * Math.cos(angle)), y: Math.round(center.y + 95 * Math.sin(angle)) })
      })
      rows += 3
      continue
    }
    component.forEach((id, index) => {
      const x = inset + (index % span) * columnGap
      const y = inset + (rows + Math.floor(index / span)) * rowGap
      nodes.push({ id, x, y, isolated: false })
    })
    rows += Math.ceil(component.length / span)
  }
  const isolated = sorted.filter(({ id }) => !visited.has(id))
  const isolatedRows = Math.max(3, rows)
  const isolatedStart = columns ? columns * columnGap + 46 : 0
  isolated.forEach(({ id }, index) => nodes.push({
    id, isolated: true,
    x: inset + isolatedStart + Math.floor(index / isolatedRows) * columnGap,
    y: inset + (index % isolatedRows) * rowGap,
  }))
  const width = nodes.reduce((max, node) => Math.max(max, node.x + inset), 630)
  const height = nodes.reduce((max, node) => Math.max(max, node.y + inset), 345)
  return { nodes, edges, width, height }
}

export function mapEdgePath(from: MapPoint, to: MapPoint, self: boolean, reciprocal: boolean) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  if (self || length === 0) {
    return `M ${from.x - 15} ${from.y - 9} c -37 -52 67 -52 30 0`
  }
  const ux = dx / length
  const uy = dy / length
  const startInset = Math.min(18, length / 3)
  const endInset = Math.min(21, length / 3)
  const start = `${from.x + ux * startInset} ${from.y + uy * startInset}`
  const end = `${to.x - ux * endInset} ${to.y - uy * endInset}`
  return reciprocal
    ? `M ${start} Q ${(from.x + to.x) / 2 - uy * 27} ${(from.y + to.y) / 2 + ux * 27} ${end}`
    : `M ${start} L ${end}`
}
