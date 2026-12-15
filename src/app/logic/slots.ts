import type { Vftable } from '../../core/model.ts'
import type { Index } from './index.ts'

export type SlotKind = 'inherited' | 'overridden' | 'new' | 'pure'

export interface SlotInfo {
  index: number
  va: number
  kind: SlotKind
  /** Address in the compared base slot, when there is one */
  baseVa: number | null
}

export interface VftableInfo {
  vftable: Vftable
  /** Type whose vftable the slots were compared with */
  comparedWith: number | null
  slots: SlotInfo[]
}

const vftableAt = (index: Index, id: number, offset: number): Vftable | undefined =>
  index.model.types[id]!.vftables.find((v) => v.offset === offset)

/** First type at or above `id`, following primary bases, that has a vftable at offset 0. */
function primaryChain(index: Index, id: number): number | null {
  const seen = new Set<number>()
  let at: number | undefined = id
  while (at !== undefined && !seen.has(at)) {
    seen.add(at)
    if (vftableAt(index, at, 0)) return at
    at = index.model.types[at]!.bases.find((b) => !b.virtual && b.mdisp === 0)?.typeId
  }
  return null
}

function reference(index: Index, id: number, table: Vftable): { id: number; table: Vftable } | null {
  const bases = index.model.types[id]!.bases.filter((b) => !b.virtual)
  const exact = bases.find((b) => b.mdisp === table.offset)
  if (exact) {
    const at = primaryChain(index, exact.typeId)
    if (at !== null) return { id: at, table: vftableAt(index, at, 0)! }
  }
  for (const base of bases) {
    if (base.mdisp > table.offset) continue
    const inner = vftableAt(index, base.typeId, table.offset - base.mdisp)
    if (inner) return { id: base.typeId, table: inner }
  }
  if (table.forTypeId !== null && table.forTypeId !== id) {
    const at = primaryChain(index, table.forTypeId)
    if (at !== null) return { id: at, table: vftableAt(index, at, 0)! }
  }
  return null
}

export function classifyVftables(index: Index, id: number): VftableInfo[] {
  const purecall = index.model.image.purecallVa
  return index.model.types[id]!.vftables.map((vftable) => {
    const ref = reference(index, id, vftable)
    const slots = vftable.slots.map((va, i): SlotInfo => {
      const baseVa = ref?.table.slots[i] ?? null
      const kind = va === purecall ? 'pure' : baseVa === null ? 'new' : baseVa === va ? 'inherited' : 'overridden'
      return { index: i, va, kind, baseVa }
    })
    return { vftable, comparedWith: ref?.id ?? null, slots }
  })
}
