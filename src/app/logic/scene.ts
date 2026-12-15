import type { GEdge, GNode, Graph } from './graph.ts'

export interface Point {
  x: number
  y: number
}

export interface SceneNode extends GNode, Point {
  w: number
  h: number
}

export interface SceneEdge extends GEdge {
  points: Point[]
  labelAt: Point | null
}

export interface Scene {
  nodes: SceneNode[]
  edges: SceneEdge[]
  width: number
  height: number
}

/** Monospace advance widths, so boxes can be sized without measuring the DOM. */
export const CHAR = 7.3
export const SMALL_CHAR = 6.1
export const LINE = 16
const PAD = 14

export interface BoxMetrics {
  w: number
  h: number
  headerH: number
}

export function measure(node: GNode, compact = false): BoxMetrics {
  if (compact) {
    const tags = node.stereotypes.length ? node.stereotypes.join(', ').length + 5 : 0
    return { w: Math.ceil((node.label.length + tags) * CHAR) + PAD * 2, h: 28, headerH: 28 }
  }
  const stereo = node.stereotypes.length ? node.stereotypes.map((s) => `<<${s}>>`).join(' ') : ''
  const headerH = 14 + LINE + (stereo ? 13 : 0) + (node.scope ? 13 : 0)
  const w = Math.max(
    140,
    node.label.length * CHAR,
    stereo.length * SMALL_CHAR,
    node.scope.length * SMALL_CHAR,
    ...node.members.map((m) => m.length * SMALL_CHAR),
  )
  const h = headerH + (node.members.length ? node.members.length * 14 + 18 : 0)
  return { w: Math.ceil(w) + PAD * 2, h, headerH }
}

function bounds(nodes: SceneNode[], edges: SceneEdge[]): Scene {
  let width = 0
  let height = 0
  for (const n of nodes) {
    width = Math.max(width, n.x + n.w)
    height = Math.max(height, n.y + n.h)
  }
  for (const e of edges) {
    for (const p of e.points) {
      width = Math.max(width, p.x)
      height = Math.max(height, p.y)
    }
  }
  return { nodes, edges, width, height }
}

/**
 * Left-to-right tree in linear time: leaves take successive rows and each
 * parent sits level with its first child, so a large tree starts at its root. Edges run from derived to base.
 */
export function treeScene(graph: Graph): Scene {
  const byKey = new Map(graph.nodes.map((n) => [n.key, n]))
  const children = new Map<string, string[]>()
  const hasParent = new Set<string>()
  for (const e of graph.edges) {
    if (e.extra || hasParent.has(e.from)) continue
    hasParent.add(e.from)
    const list = children.get(e.to)
    if (list) list.push(e.from)
    else children.set(e.to, [e.from])
  }
  const order = new Map(graph.nodes.map((n, i) => [n.key, i]))
  for (const list of children.values()) list.sort((a, b) => order.get(a)! - order.get(b)!)

  const depth = new Map<string, number>()
  const columns: number[] = []
  const y = new Map<string, number>()
  let row = 0
  const ROW = 38
  const place = (key: string, level: number): number => {
    depth.set(key, level)
    columns[level] = Math.max(columns[level] ?? 0, measure(byKey.get(key)!, true).w)
    const kids = (children.get(key) ?? []).filter((k) => !depth.has(k))
    let at: number
    if (kids.length === 0) at = row++ * ROW
    else {
      const ys = kids.map((k) => place(k, level + 1))
      at = ys[0]!
    }
    y.set(key, at)
    return at
  }
  for (const n of graph.nodes) if (!hasParent.has(n.key)) place(n.key, 0)

  // The stub left of a child has to hold its edge label.
  const stub = Math.max(30, ...graph.edges.map((e) => e.label.length * SMALL_CHAR + 10))
  const x: number[] = []
  columns.reduce((sum, w, i) => {
    x[i] = sum
    return sum + w + stub + 34
  }, 0)
  const nodes = graph.nodes
    .filter((n) => depth.has(n.key))
    .map((n): SceneNode => ({ ...n, ...measure(n, true), x: x[depth.get(n.key)!]!, y: y.get(n.key)! }))
  const placed = new Map(nodes.map((n) => [n.key, n]))
  const edges = graph.edges.flatMap((e): SceneEdge[] => {
    const from = placed.get(e.from)
    const to = placed.get(e.to)
    if (!from || !to) return []
    const a = { x: from.x, y: from.y + from.h / 2 }
    const b = { x: to.x + to.w, y: to.y + to.h / 2 }
    const mid = e.extra ? (a.x + b.x) / 2 : a.x - stub
    return [{ ...e, points: [a, { x: mid, y: a.y }, { x: mid, y: b.y }, b], labelAt: e.label ? { x: mid + 4, y: a.y - 4 } : null }]
  })
  return bounds(nodes, edges)
}

/** The generic class on the left, its instantiations stacked to the right. */
export function templateScene(graph: Graph): Scene {
  const [generic, ...instances] = graph.nodes
  if (!generic) return bounds([], [])
  const gm = measure(generic)
  const paramsW = Math.max(0, ...generic.params.map((p) => p.length * CHAR)) + 24
  const paramsH = generic.params.length ? generic.params.length * 14 + 10 : 0
  const g: SceneNode = { ...generic, w: gm.w + paramsW / 2, h: Math.max(gm.h, 60), x: 0, y: paramsH }

  const labelW = Math.max(120, ...graph.edges.map((e) => e.label.length * SMALL_CHAR)) + 24
  const trunk = g.x + g.w + Math.max(40, paramsW)
  const left = trunk + labelW
  let top = paramsH
  const nodes: SceneNode[] = [g]
  const edges: SceneEdge[] = []
  instances.forEach((node, i) => {
    const m = measure(node)
    const placed: SceneNode = { ...node, ...m, x: left, y: top }
    nodes.push(placed)
    top += m.h + 18
    const mid = placed.y + placed.h / 2
    const anchor = g.y + g.h / 2
    edges.push({
      ...graph.edges[i]!,
      points: [{ x: left, y: mid }, { x: trunk, y: mid }, { x: trunk, y: anchor }, { x: g.x + g.w, y: anchor }],
      labelAt: { x: trunk + 10, y: mid - 5 },
    })
  })
  return bounds(nodes, edges)
}
