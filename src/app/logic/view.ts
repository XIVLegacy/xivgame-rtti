import type { SceneNode } from './scene.ts'

/**
 * Where to put a window of the given size, in scene units, so that the focus
 * node is inside it and as many other nodes as possible are too. Ties go to the
 * window that centres the focus best. Returns the top left corner.
 */
export function bestWindow(nodes: SceneNode[], focus: SceneNode, width: number, height: number): { x: number; y: number } {
  // Positions of one edge: centred, or flush against some node, keeping the focus inside
  const candidates = (size: number, start: (n: SceneNode) => number, extent: (n: SceneNode) => number): number[] => {
    const centred = start(focus) + extent(focus) / 2 - size / 2
    const min = start(focus) + extent(focus) - size
    const max = start(focus)
    if (min > max) return [centred]
    const clamp = (v: number): number => Math.max(min, Math.min(max, v))
    return [...new Set([centred, ...nodes.flatMap((n) => [clamp(start(n)), clamp(start(n) + extent(n) - size)])])].sort(
      (a, b) => Math.abs(a - centred) - Math.abs(b - centred),
    )
  }
  const xs = candidates(width, (n) => n.x, (n) => n.w)
  const ys = candidates(height, (n) => n.y, (n) => n.h)
  let best = { x: xs[0]!, y: ys[0]! }
  let most = -1
  let near = Infinity
  for (const x of xs) {
    const column = nodes.filter((n) => n.x >= x && n.x + n.w <= x + width)
    if (column.length < most) continue
    for (const y of ys) {
      let count = 0
      for (const n of column) if (n.y >= y && n.y + n.h <= y + height) count++
      const far = Math.hypot(x - xs[0]!, y - ys[0]!)
      if (count > most || (count === most && far < near)) {
        best = { x, y }
        most = count
        near = far
      }
    }
  }
  return best
}
