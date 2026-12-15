import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api.js'
import type { Graph } from './graph.ts'
import { measure, SMALL_CHAR, type Scene, type SceneEdge, type SceneNode } from './scene.ts'

export type Direction = 'UP' | 'LEFT'

/** Wide fan-out reads better stacked beside its base than spread in one row. */
export function autoDirection(graph: Graph): Direction {
  const fan = new Map<string, number>()
  for (const e of graph.edges) fan.set(e.to, (fan.get(e.to) ?? 0) + 1)
  return Math.max(0, ...fan.values()) > 7 ? 'LEFT' : 'UP'
}

export function toElk(graph: Graph, direction: Direction): ElkNode {
  return {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': direction === 'UP' ? '32' : '18',
      'elk.layered.spacing.nodeNodeBetweenLayers': '52',
      'elk.spacing.componentComponent': '40',
      'elk.aspectRatio': '1.6',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.layered.mergeEdges': 'false',
    },
    children: graph.nodes.map((n) => {
      const { w, h } = measure(n)
      return { id: n.key, width: w, height: h }
    }),
    edges: graph.edges.map((e, i) => ({
      id: `e${i}`,
      sources: [e.from],
      targets: [e.to],
      labels: e.label ? [{ text: e.label, width: e.label.length * SMALL_CHAR, height: 13 }] : [],
    })),
  }
}

export function fromElk(graph: Graph, laid: ElkNode): Scene {
  const at = new Map((laid.children ?? []).map((c) => [c.id, c]))
  const nodes = graph.nodes.map((n): SceneNode => {
    const c = at.get(n.key)
    return { ...n, ...measure(n), x: c?.x ?? 0, y: c?.y ?? 0 }
  })
  const laidEdges = new Map((laid.edges ?? []).map((e: ElkExtendedEdge) => [e.id, e]))
  const edges = graph.edges.map((e, i): SceneEdge => {
    const laidEdge = laidEdges.get(`e${i}`)
    const section = laidEdge?.sections?.[0]
    const label = laidEdge?.labels?.[0]
    return {
      ...e,
      points: section ? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint] : [],
      labelAt: label && label.x !== undefined && label.y !== undefined ? { x: label.x, y: label.y + 10 } : null,
    }
  })
  return { nodes, edges, width: laid.width ?? 0, height: laid.height ?? 0 }
}
