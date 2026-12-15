export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Squarified treemap. `values` must be positive and sorted descending. */
export function treemap(values: readonly number[], area: Rect): Rect[] {
  const total = values.reduce((a, b) => a + b, 0)
  if (total <= 0) return []
  const sizes = values.map((v) => (v / total) * area.w * area.h)
  const out: Rect[] = []
  let { x, y, w, h } = area
  let start = 0
  const worst = (from: number, to: number, side: number): number => {
    let sum = 0
    for (let i = from; i < to; i++) sum += sizes[i]!
    const s2 = side * side
    return Math.max((s2 * sizes[from]!) / (sum * sum), (sum * sum) / (s2 * sizes[to - 1]!))
  }
  while (start < sizes.length) {
    const side = Math.min(w, h)
    let end = start + 1
    while (end < sizes.length && worst(start, end + 1, side) <= worst(start, end, side)) end++
    let sum = 0
    for (let i = start; i < end; i++) sum += sizes[i]!
    const thick = sum / side
    let at = 0
    for (let i = start; i < end; i++) {
      const len = sizes[i]! / thick
      out.push(w >= h ? { x, y: y + at, w: thick, h: len } : { x: x + at, y, w: len, h: thick })
      at += len
    }
    if (w >= h) {
      x += thick
      w -= thick
    } else {
      y += thick
      h -= thick
    }
    start = end
  }
  return out
}
