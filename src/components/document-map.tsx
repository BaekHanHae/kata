import { Minus, Plus, RotateCcw, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react'
import { customDocumentDetails, customDocumentType } from '../core/custom-type'
import { layoutDocumentMap, mapEdgePath, type MapPoint } from '../core/document-map'
import { documentTitle } from '../core/document-search'
import type { DocumentRecord } from '../core/store'
import { boardLabels, type BoardType } from './type-board'

export const mapLabels = {
  en: {
    title: 'Relationship map', close: 'Close map', types: 'Filter by type',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out', reset: 'Reset map view', none: 'No documents to show.',
    isolated: 'No connections', moved: 'Moved', keys: 'Use arrow keys to pan the map or move a focused document.',
  },
  ko: {
    title: '관계 지도', close: '지도 닫기', types: '타입 필터',
    zoomIn: '확대', zoomOut: '축소', reset: '지도 보기 초기화', none: '표시할 문서가 없습니다.',
    isolated: '연결 없음', moved: '이동함', keys: '방향키로 지도를 움직이거나 초점을 둔 문서를 옮길 수 있습니다.',
  },
  ja: {
    title: '関係マップ', close: 'マップを閉じる', types: '型の絞り込み',
    zoomIn: '拡大', zoomOut: '縮小', reset: 'マップ表示をリセット', none: '表示する文書がありません。',
    isolated: 'つながりなし', moved: '移動しました', keys: '矢印キーでマップやフォーカスした文書を移動できます。',
  },
} as const

type Locale = keyof typeof mapLabels
type Camera = MapPoint & { scale: number }
type Drag = { client: MapPoint; start: MapPoint; origin: MapPoint; id?: string; moved: boolean }
type Pinch = { camera: Camera; center: MapPoint; distance: number }
const initialCamera: Camera = { x: 0, y: 0, scale: 1 }
const palette = ['var(--primary)', 'var(--pass)', 'var(--ask)', 'var(--vermillion)', 'var(--map-violet)', 'var(--map-teal)']
const builtinColors = new Map([['견적서', palette[0]], ['청구서', palette[1]], ['작업지시', palette[2]]])
const arrows: Partial<Record<string, MapPoint>> = {
  ArrowLeft: { x: -16, y: 0 }, ArrowRight: { x: 16, y: 0 },
  ArrowUp: { x: 0, y: -16 }, ArrowDown: { x: 0, y: 16 },
}

function typeColors(types: Map<string, string>) {
  const colors = new Map(builtinColors)
  const used = new Set(colors.values())
  for (const [key, name] of [...types].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    if (colors.has(key)) continue
    const hash = [...name].reduce((value, char) => Math.imul(value ^ char.codePointAt(0)!, 16777619), 2166136261) >>> 0
    const candidates = palette.map((_, index) => palette[(hash + index) % palette.length])
    const color = candidates.find(value => !used.has(value)) ?? candidates[0]
    colors.set(key, color)
    used.add(color)
  }
  return colors
}

function nodeLabel(title: string) {
  let label = ''
  let columns = 0
  for (const char of title) {
    columns += /[\u0000-\u00ff]/u.test(char) ? 1 : 2
    if (columns > 20) return label.trimEnd() + '…'
    label += char
  }
  return label
}

function zoom(camera: Camera, factor: number, from: MapPoint, to = from): Camera {
  const scale = Math.max(.55, Math.min(4, camera.scale * factor))
  const ratio = scale / camera.scale
  return { x: to.x - (from.x - camera.x) * ratio, y: to.y - (from.y - camera.y) * ratio, scale }
}

function between(a: MapPoint, b: MapPoint) {
  return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.hypot(a.x - b.x, a.y - b.y) }
}

export function DocumentMap({ dialog, active, records, types, locale, canBoard, onView, onOpen, onClose }: {
  dialog: RefObject<HTMLDialogElement | null>; active: boolean; records: DocumentRecord[];
  types: BoardType[]; locale: Locale; canBoard: boolean; onView: (board: boolean) => void;
  onOpen: (record: DocumentRecord) => void; onClose: () => void;
}) {
  const t = mapLabels[locale]
  const view = boardLabels[locale]
  const id = useId()
  const svgRef = useRef<SVGSVGElement>(null)
  const [camera, setCamera] = useState(initialCamera)
  const [positions, setPositions] = useState(new Map<string, MapPoint>())
  const [hidden, setHidden] = useState(new Set<string>())
  const [announcement, setAnnouncement] = useState('')
  const [dragging, setDragging] = useState(false)
  const pointers = useRef(new Map<number, MapPoint>())
  const drag = useRef<Drag>(undefined)
  const pinch = useRef<Pinch>(undefined)
  const { nodes, edges, width, height } = useMemo(() => layoutDocumentMap(records), [records])
  const info = useMemo(() => {
    const names = new Map(types.map(type => [type.key, type.name]))
    const entries = records.map(record => {
      const custom = record.type === customDocumentType ? customDocumentDetails(record.fields)?.definition : undefined
      const key = custom?.key ?? record.type
      const name = names.get(key) ?? custom?.name ?? record.type
      return { record, key, name, title: documentTitle(record) || name }
    })
    const colors = typeColors(new Map(entries.map(({ key, name }) => [key, name])))
    return new Map(entries.map(entry => [entry.record.id, { ...entry, color: colors.get(entry.key)! }]))
  }, [records, types])
  const filters = [...new Map([...info.values()].map(value => [value.key, value])).values()]
    .sort((a, b) => a.name.localeCompare(b.name, locale))
  const visible = new Map(nodes.filter(node => !hidden.has(info.get(node.id)!.key))
    .map(node => [node.id, { ...node, ...positions.get(node.id) }]))
  const visibleEdges = edges.filter(edge => visible.has(edge.from) && visible.has(edge.to))
  const targets = new Set(visibleEdges.map(edge => JSON.stringify([edge.from, edge.to])))
  const hasVisible = visible.size > 0

  useEffect(() => {
    const svg = svgRef.current
    if (!active || !svg) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const point = toSvg(svg, event.clientX, event.clientY)
      setCamera(current => zoom(current, Math.exp(-Math.sign(event.deltaY) * .16), point))
    }
    svg.addEventListener('wheel', wheel, { passive: false })
    return () => svg.removeEventListener('wheel', wheel)
  }, [active, hasVisible])

  function moveNode(nodeId: string, point: MapPoint) {
    const bounded = { x: Math.max(50, Math.min(width - 50, point.x)), y: Math.max(36, Math.min(height - 44, point.y)) }
    setPositions(current => new Map(current).set(nodeId, bounded))
  }

  function startPointer(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || pointers.current.size >= 2) return
    const point = toSvg(event.currentTarget, event.clientX, event.clientY)
    const nodeId = (event.target as Element).closest('[data-map-node]')?.getAttribute('data-map-node')
    const node = nodeId ? visible.get(nodeId) : undefined
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, point)
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = { camera, ...between(a, b) }
      drag.current = undefined
    } else {
      drag.current = { client: { x: event.clientX, y: event.clientY }, start: point, origin: node ?? camera,
        id: node?.id, moved: false }
    }
  }

  function movePointer(event: PointerEvent<SVGSVGElement>) {
    if (!pointers.current.has(event.pointerId)) return
    const point = toSvg(event.currentTarget, event.clientX, event.clientY)
    pointers.current.set(event.pointerId, point)
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const gesture = between(a, b)
      const original = pinch.current
      setCamera(zoom(original.camera, gesture.distance / Math.max(1, original.distance), original.center, gesture.center))
      return
    }
    const current = drag.current
    if (!current || (!current.moved && Math.hypot(event.clientX - current.client.x, event.clientY - current.client.y) < 5)) return
    if (!current.moved) setDragging(true)
    current.moved = true
    const x = point.x - current.start.x
    const y = point.y - current.start.y
    if (current.id) moveNode(current.id, { x: current.origin.x + x / camera.scale, y: current.origin.y + y / camera.scale })
    else setCamera(previous => ({ ...previous, x: current.origin.x + x, y: current.origin.y + y }))
  }

  function endPointer(event: PointerEvent<SVGSVGElement>, cancelled: boolean) {
    if (!pointers.current.delete(event.pointerId)) return
    if (pinch.current) {
      pinch.current = undefined
      // A finger left after a pinch is ignored until it is lifted.
      pointers.current.clear()
    }
    const current = drag.current
    drag.current = undefined
    setDragging(false)
    const target = current?.id ? info.get(current.id) : undefined
    if (!cancelled && target) {
      if (current?.moved) setAnnouncement(`${target.title} · ${t.moved}`)
      else onOpen(target.record)
    }
  }

  const center = { x: width / 2, y: height / 2 }
  return <dialog ref={dialog} className="document-map" aria-labelledby={id + '-title'} onClose={onClose}>
    <header className="map-header">
      <h1 id={id + '-title'}>{t.title}</h1>
      <div className="board-segments" role="group" aria-label={view.switch}>
        <button type="button" aria-pressed={false} onClick={() => onView(false)}>{view.list}</button>
        <button type="button" aria-pressed={false} disabled={!canBoard} onClick={() => onView(true)}>{view.board}</button>
        <button type="button" aria-pressed={true}>{view.map}</button>
      </div>
      <form method="dialog" className="map-close">
        <button type="submit" aria-label={t.close} autoFocus><X aria-hidden="true" /></button>
      </form>
    </header>
    <div className="map-filters" role="group" aria-label={t.types}>
      {filters.map(({ key, name, color }) => <button type="button" key={key}
        aria-pressed={!hidden.has(key)} onClick={() => setHidden(current => {
          const next = new Set(current)
          if (!next.delete(key)) next.add(key)
          return next
        })}>
        <span aria-hidden="true" style={{ '--map-type': color } as CSSProperties} />{name}
      </button>)}
    </div>
    <div className="map-stage">
      <p id={id + '-keys'} className="sr-only">{t.keys}</p>
      <p role="status" className="sr-only">{announcement}</p>
      {hasVisible && <svg ref={svgRef} viewBox={`0 0 ${width} ${height}`} aria-label={t.title}
        aria-describedby={id + '-keys'} tabIndex={0} data-dragging={dragging}
        onPointerDown={startPointer} onPointerMove={movePointer} onPointerUp={event => endPointer(event, false)}
        onPointerCancel={event => endPointer(event, true)} onLostPointerCapture={event => endPointer(event, true)}
        onKeyDown={event => {
          const delta = arrows[event.key]
          if (!delta || event.target !== event.currentTarget) return
          event.preventDefault()
          setCamera(current => ({ ...current, x: current.x - delta.x * 2, y: current.y - delta.y * 2 }))
        }}>
        <defs>
          <marker id={id + '-arrow'} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0 L10 5 L0 10 Z" className="map-arrow" />
          </marker>
        </defs>
        <g className="map-scene" transform={`translate(${camera.x} ${camera.y}) scale(${camera.scale})`}>
          <g aria-hidden="true" className="map-edges">
            {visibleEdges.map(({ from, to }) => <path key={JSON.stringify([from, to])} data-from={from} data-to={to}
              d={mapEdgePath(visible.get(from)!, visible.get(to)!, from === to, targets.has(JSON.stringify([to, from])))}
              markerEnd={`url(#${id}-arrow)`} />)}
          </g>
          {Array.from(visible.values(), node => {
            const { record, title, name, color } = info.get(node.id)!
            return <g key={node.id} data-map-node={node.id} data-isolated={node.isolated} role="button" tabIndex={0}
              aria-label={`${title} · ${name}${node.isolated ? ` · ${t.isolated}` : ''}`}
              transform={`translate(${node.x} ${node.y})`} style={{ '--map-type': color } as CSSProperties}
              onClick={event => { if (!event.detail) onOpen(record) }}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(record); return }
                const delta = arrows[event.key]
                if (!delta) return
                event.preventDefault()
                moveNode(node.id, { x: node.x + delta.x, y: node.y + delta.y })
                setAnnouncement(`${title} · ${t.moved}`)
              }}>
              <title>{title}</title>
              <rect x="-75" y="-23" width="150" height="66" fill="transparent" />
              <circle r={node.isolated ? 13 : 17} />
              <text y="36" textAnchor="middle">{nodeLabel(title)}</text>
            </g>
          })}
        </g>
      </svg>}
      {!hasVisible && <p className="map-empty">{t.none}</p>}
      <div className="map-zoom">
        <button type="button" aria-label={t.zoomOut} onClick={() => setCamera(current => zoom(current, 1 / 1.25, center))}><Minus aria-hidden="true" /></button>
        <button type="button" aria-label={t.zoomIn} onClick={() => setCamera(current => zoom(current, 1.25, center))}><Plus aria-hidden="true" /></button>
        <button type="button" aria-label={t.reset} onClick={() => setCamera(initialCamera)}><RotateCcw aria-hidden="true" /></button>
      </div>
    </div>
  </dialog>
}

function toSvg(svg: SVGSVGElement, x: number, y: number): MapPoint {
  const matrix = svg.getScreenCTM()
  return matrix ? new DOMPoint(x, y).matrixTransform(matrix.inverse()) : { x, y }
}
