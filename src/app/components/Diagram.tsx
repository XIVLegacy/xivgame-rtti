'use client'
import { select } from 'd3-selection'
import { zoom, zoomIdentity, zoomTransform, type ZoomBehavior } from 'd3-zoom'
import { useEffect, useImperativeHandle, useRef, type KeyboardEvent, type MouseEvent, type Ref } from 'react'
import type { Scene, SceneEdge, SceneNode } from '../logic/scene.ts'
import { bestWindow } from '../logic/view.ts'

export interface DiagramHandle {
  fit: () => void
  zoomBy: (factor: number) => void
  svg: () => SVGSVGElement
}

export interface DiagramProps {
  scene: Scene
  label: string
  compact?: boolean
  /** Most derived types that one "+N" press adds; all of them when unset */
  page?: number
  href: (node: SceneNode) => string | null
  onMore?: (node: SceneNode) => void
  onCollapse?: (node: SceneNode) => void
  handle?: Ref<DiagramHandle>
}

export function Markers({ id }: { id: string }) {
  return (
    <defs>
      <marker id={`${id}-tri`} viewBox="-1 -1 15 15" refX="12" refY="6" markerWidth="15" markerHeight="15" markerUnits="userSpaceOnUse" orient="auto">
        <path className="tri" d="M0,0 L12,6 L0,12 Z" />
      </marker>
      <marker id={`${id}-open`} viewBox="-1 -1 12 12" refX="10" refY="5" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto">
        <path className="open" d="M0,0 L10,5 L0,10" />
      </marker>
    </defs>
  )
}

const path = (edge: SceneEdge): string => edge.points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ')

function Button({ x, y, text, title, run }: { x: number; y: number; text: string; title: string; run: () => void }) {
  const width = text.length * 7 + 10
  const activate = (e: MouseEvent | KeyboardEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    run()
  }
  return (
    <g
      className="btn"
      role="button"
      tabIndex={0}
      aria-label={title}
      transform={`translate(${x - width / 2},${y - 8})`}
      onClick={activate}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && activate(e)}
    >
      <title>{title}</title>
      <rect width={width} height="16" rx="8" />
      <text x={width / 2} y="11.5" textAnchor="middle">
        {text}
      </text>
    </g>
  )
}

type BoxProps = { node: SceneNode } & Pick<DiagramProps, 'compact' | 'page' | 'href' | 'onMore' | 'onCollapse'>

function Box({ node, compact, page = Infinity, href, onMore, onCollapse }: BoxProps) {
  const target = href(node)
  const stereo = node.stereotypes.map((s) => `<<${s}>>`).join(' ')
  const headerH = compact ? node.h : node.members.length ? 14 + 16 + (stereo ? 13 : 0) + (node.scope ? 13 : 0) : node.h
  const classes = ['node', node.focus && 'focus', node.external && 'external', node.stereotypes.includes('abstract') && 'abstract']
  const go = (): void => {
    if (target) location.hash = target
  }
  let line = 6
  const next = (h: number): number => (line += h) - 4
  const mid = node.x + node.w / 2
  const paramsW = Math.max(0, ...node.params.map((p) => p.length * 7.3)) + 24
  return (
    <>
      <g
        className={classes.filter(Boolean).join(' ')}
        role="link"
        tabIndex={0}
        aria-label={`${node.stereotypes.join(' ')} ${node.name}`}
        data-x={mid}
        data-y={node.y + node.h / 2}
        onClick={go}
        onKeyDown={(e) => e.key === 'Enter' && go()}
      >
        <title>{node.name}</title>
        <rect className="box" x={node.x} y={node.y} width={node.w} height={node.h} rx="5" />
        <rect className="head" x={node.x + 1.5} y={node.y + 1.5} width={node.w - 3} height={headerH - 3} rx="4" />
        {compact ? (
          <text x={mid} y={node.y + 18} textAnchor="middle">
            {stereo && <tspan className="dim">{`<<${node.stereotypes.join(', ')}>> `}</tspan>}
            <tspan className="name">{node.label}</tspan>
          </text>
        ) : (
          <>
            {stereo && (
              <text className="dim" x={mid} y={node.y + next(13)} textAnchor="middle">
                {stereo}
              </text>
            )}
            <text className="name" x={mid} y={node.y + next(16)} textAnchor="middle">
              {node.label}
            </text>
            {node.scope && (
              <text className="dim" x={mid} y={node.y + next(13)} textAnchor="middle">
                {node.scope}
              </text>
            )}
            {node.members.length > 0 && (
              <>
                <line className="sep" x1={node.x} x2={node.x + node.w} y1={node.y + headerH} y2={node.y + headerH} />
                {node.members.map((m, i) => (
                  <text key={i} className="member" x={node.x + 10} y={node.y + headerH + 16 + i * 14}>
                    {m}
                  </text>
                ))}
              </>
            )}
          </>
        )}
        {node.params.length > 0 && (
          <g>
            <rect className="params" x={node.x + node.w - paramsW * 0.6} y={node.y - node.params.length * 14 + 2} width={paramsW} height={node.params.length * 14 + 8} />
            {node.params.map((p, i) => (
              <text key={p} className="member" x={node.x + node.w - paramsW * 0.6 + 10} y={node.y - node.params.length * 14 + 16 + i * 14}>
                {p}
              </text>
            ))}
          </g>
        )}
      </g>
      {/* Tree edges arrive at mid height on the right, so compact buttons sit on the top edge. */}
      {node.hidden > 0 && onMore && (
        <Button
          x={compact ? node.x + node.w - (node.collapsible ? 26 : 8) : mid + (node.collapsible ? 14 : 0)}
          y={compact ? node.y : node.y + node.h}
          text={`+${node.hidden}`}
          title={`Show ${node.hidden > page ? `${page} of ${node.hidden}` : node.hidden} more derived types of ${node.label}`}
          run={() => onMore(node)}
        />
      )}
      {node.collapsible && onCollapse && (
        <Button x={compact ? node.x + node.w - 4 : mid - (node.hidden > 0 ? 16 : 0)} y={compact ? node.y : node.y + node.h} text="-" title={`Hide derived types of ${node.label}`} run={() => onCollapse(node)} />
      )}
    </>
  )
}

export function Diagram({ scene, label, compact = false, page, href, onMore, onCollapse, handle }: DiagramProps) {
  const svg = useRef<SVGSVGElement>(null)
  const view = useRef<SVGGElement>(null)
  const behavior = useRef<ZoomBehavior<SVGSVGElement, unknown>>(null)
  const sceneRef = useRef<Scene | null>(null)
  /** The node whose button was pressed, to be held still through the next layout */
  const pressed = useRef<string | null>(null)

  const apply = (x: number, y: number, k: number): void => {
    select(svg.current!).call(behavior.current!.transform, zoomIdentity.translate(x, y).scale(k))
  }

  /** Fit everything; when that would be unreadably small, stay legible at the focus node or the top left. */
  const fit = (readable = false): void => {
    const { width, height, nodes } = sceneRef.current!
    const box = svg.current!.getBoundingClientRect()
    if (!box.width || !width) return
    const pad = 40
    let k = Math.min(1.2, (box.width - pad) / width, (box.height - pad) / height)
    const focus = nodes.find((n) => n.focus)
    if (readable && k < 0.55 && focus) {
      k = 0.6
      const at = bestWindow(nodes, focus, (box.width - pad) / k, (box.height - pad) / k)
      apply(pad / 2 - at.x * k, pad / 2 - at.y * k, k)
    } else if (readable && k < 0.55) apply(pad / 2, pad / 2, 0.6)
    else apply((box.width - width * k) / 2, (box.height - height * k) / 2, k)
  }

  useEffect(() => {
    const node = svg.current!
    const z = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.03, 3])
      .clickDistance(5)
      .on('zoom', (event) => view.current!.setAttribute('transform', event.transform.toString()))
    behavior.current = z
    select(node).call(z).on('dblclick.zoom', null)
    // When the canvas changes size, what was in the middle stays in the middle.
    let size = node.getBoundingClientRect()
    const resized = new ResizeObserver(() => {
      const next = node.getBoundingClientRect()
      if (!next.width || !next.height) return
      const { x, y, k } = zoomTransform(node)
      apply(x + (next.width - size.width) / 2, y + (next.height - size.height) / 2, k)
      size = next
    })
    resized.observe(node)
    return () => {
      resized.disconnect()
      select(node).on('.zoom', null)
    }
  }, [])

  /**
   * After an expansion, collapse or option change the zoom stays, and so does
   * the screen position of one node: the pressed one, else the one nearest the
   * middle of the view.
   */
  const keepPlace = (before: Scene, after: Scene): boolean => {
    const box = svg.current!.getBoundingClientRect()
    const { x, y, k } = zoomTransform(svg.current!)
    const next = new Map(after.nodes.map((n) => [n.key, n]))
    const off = (n: SceneNode): number => Math.hypot(x + (n.x + n.w / 2) * k - box.width / 2, y + (n.y + n.h / 2) * k - box.height / 2)
    const kept = before.nodes.filter((n) => next.has(n.key)).sort((a, b) => off(a) - off(b))
    const anchor = kept.find((n) => n.key === pressed.current) ?? kept[0]
    if (!anchor) return false
    const moved = next.get(anchor.key)!
    apply(x + (anchor.x - moved.x) * k, y + (anchor.y - moved.y) * k, k)
    return true
  }

  useEffect(() => {
    const before = sceneRef.current
    sceneRef.current = scene
    if (!before || !keepPlace(before, scene)) fit(true)
    pressed.current = null
  }, [scene])

  useImperativeHandle(handle, () => ({
    fit: () => fit(false),
    zoomBy: (factor) => {
      select(svg.current!).call(behavior.current!.scaleBy, factor)
    },
    svg: () => svg.current!,
  }))

  const onKey = (e: KeyboardEvent): void => {
    const pan = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key]
    const selection = select(svg.current!)
    if (pan) selection.call(behavior.current!.translateBy, pan[0]!, pan[1]!)
    else if (e.key === '+' || e.key === '=') selection.call(behavior.current!.scaleBy, 1.25)
    else if (e.key === '-') selection.call(behavior.current!.scaleBy, 0.8)
    else if (e.key === '0') fit()
    else return
    e.preventDefault()
  }

  const hold =
    (run: (node: SceneNode) => void) =>
    (node: SceneNode): void => {
      pressed.current = node.key
      run(node)
    }

  // Keyboard focus on an off-screen node brings it to the middle.
  const onFocus = (e: { target: Element }): void => {
    const node = e.target.closest<SVGGElement>('.node')
    if (!node || !node.matches(':focus-visible')) return
    const a = node.getBoundingClientRect()
    const b = svg.current!.getBoundingClientRect()
    if (a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom) return
    select(svg.current!).call(behavior.current!.translateTo, Number(node.dataset.x), Number(node.dataset.y))
  }

  return (
    <svg ref={svg} className="dg canvas" tabIndex={0} role="group" aria-label={`${label}. Arrow keys pan, plus and minus zoom, 0 fits.`} onKeyDown={onKey} onFocus={onFocus}>
      <Markers id="dg" />
      <g ref={view} data-view>
        {scene.edges.map((e, i) => (
          <g key={`${e.from}-${e.to}-${i}`}>
            <path className={`edge ${e.kind}${e.extra ? ' extra' : ''}`} d={path(e)} markerEnd={`url(#dg-${e.kind === 'generalization' ? 'tri' : 'open'})`} />
            {e.label && e.labelAt && (
              <text className="edge-label" x={e.labelAt.x} y={e.labelAt.y}>
                {e.label}
              </text>
            )}
          </g>
        ))}
        {scene.nodes.map((n) => (
          <Box key={n.key} node={n} compact={compact} page={page} href={href} onMore={onMore && hold(onMore)} onCollapse={onCollapse && hold(onCollapse)} />
        ))}
      </g>
    </svg>
  )
}
