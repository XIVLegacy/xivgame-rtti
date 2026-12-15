import type { TypeInfo } from '../../core/model.ts'
import { baseName } from './names.ts'

export interface SearchEntry {
  id: number
  short: string
  base: string
  full: string
  mangled: string
}

export function buildSearch(types: readonly TypeInfo[]): SearchEntry[] {
  return types.map((t) => ({
    id: t.id,
    short: t.shortName.toLowerCase(),
    base: baseName(t.shortName).toLowerCase(),
    full: t.name.toLowerCase(),
    mangled: t.mangled.toLowerCase(),
  }))
}

/** Lower is better; null when the entry does not match. */
function rank(entry: SearchEntry, q: string): number | null {
  if (entry.short === q) return 0
  if (entry.full === q) return 1
  if (entry.base === q) return 2
  if (entry.short.startsWith(q)) return 3
  if (entry.short.includes(q)) return 4
  if (entry.full.startsWith(q)) return 5
  if (entry.full.includes(q)) return 6
  if (entry.mangled.includes(q)) return 7
  const words = q.split(/\s+/)
  if (words.length > 1 && words.every((w) => entry.full.includes(w))) return 8
  return null
}

export function search(entries: readonly SearchEntry[], query: string, limit = 50): { ids: number[]; total: number } {
  const q = query.trim().toLowerCase()
  if (!q) return { ids: [], total: 0 }
  const hits: [number, SearchEntry][] = []
  for (const entry of entries) {
    const r = rank(entry, q)
    if (r !== null) hits.push([r, entry])
  }
  hits.sort(([ra, a], [rb, b]) => ra - rb || a.full.length - b.full.length || (a.full < b.full ? -1 : a.full > b.full ? 1 : a.id - b.id))
  return { ids: hits.slice(0, limit).map(([, e]) => e.id), total: hits.length }
}
