// MSVC 32-bit RTTI scanner. Works on VAs only, names stay mangled.
import type { PeImage } from './pe.ts'
import { isAddressOperand } from './x86.ts'

export const BCD_NOTVISIBLE = 0x01
export const BCD_AMBIGUOUS = 0x02
export const BCD_PRIVORPROTBASE = 0x04
export const BCD_HASPCHD = 0x40

export const CHD_MULTINH = 0x1
export const CHD_VIRTINH = 0x2
export const CHD_AMBIGUOUS = 0x4

const MAX_NAME = 8192
const MAX_BASES = 4096
// MSVC cuts over-long names and ends them with an MD5 of the full spelling
export const HASHED_NAME = /[0-9a-f]{32}$/

export interface Bcd {
  typeDescriptorVa: number
  numContainedBases: number
  mdisp: number
  pdisp: number
  vdisp: number
  attributes: number
  classDescriptorVa: number | null
}

export interface Chd {
  attributes: number
  /** BaseClassArray in preorder, entry 0 is the class itself */
  bases: Bcd[]
}

export interface Col {
  va: number
  offset: number
  typeDescriptorVa: number
  chd: Chd
}

export interface RawVftable {
  va: number
  col: Col
  slots: number[]
}

export interface RttiScan {
  /** TypeDescriptor VA -> mangled name */
  typeDescriptors: Map<number, string>
  cols: Map<number, Col>
  vftables: RawVftable[]
  chdOf(va: number): Chd | null
}

/** TypeDescriptor { pVFTable, spare, char name[] } with a name starting ".?A" */
export function findTypeDescriptors(pe: PeImage): Map<number, string> {
  const found = new Map<number, string>()
  for (const s of pe.sections) {
    if (s.executable) continue
    for (let at = 8; at + 4 <= s.size; at += 4) {
      const offset = s.rawOffset + at
      if ((pe.u32(offset) & 0xffffff) !== 0x413f2e) continue
      if (pe.u32(offset - 4) !== 0 || pe.offsetOf(pe.u32(offset - 8)) < 0) continue
      const name = readName(pe, offset, s.rawOffset + s.size)
      if (name !== null) found.set(s.va + at - 8, name)
    }
  }
  return found
}

function readName(pe: PeImage, start: number, end: number): string | null {
  let name = ''
  for (let i = start; i < end && i - start < MAX_NAME; i++) {
    const c = pe.bytes[i]
    if (c === 0) return name.endsWith('@') || HASHED_NAME.test(name) ? name : null
    if (c < 0x20 || c > 0x7e) return null
    name += String.fromCharCode(c)
  }
  return null
}

function chdReader(pe: PeImage, typeDescriptors: Map<number, string>): (va: number) => Chd | null {
  const cache = new Map<number, Chd | null>()

  const readBcd = (va: number): Bcd | null => {
    const o = pe.offsetOf(va, 24)
    if (o < 0) return null
    const typeDescriptorVa = pe.u32(o)
    if (!typeDescriptors.has(typeDescriptorVa)) return null
    const attributes = pe.u32(o + 20)
    let classDescriptorVa: number | null = null
    if (attributes & BCD_HASPCHD) {
      const p = pe.offsetOf(va + 24)
      if (p >= 0) classDescriptorVa = pe.u32(p)
    }
    return {
      typeDescriptorVa,
      numContainedBases: pe.u32(o + 4),
      mdisp: pe.i32(o + 8),
      pdisp: pe.i32(o + 12),
      vdisp: pe.i32(o + 16),
      attributes,
      classDescriptorVa,
    }
  }

  const read = (va: number): Chd | null => {
    const o = pe.offsetOf(va, 16)
    if (o < 0 || pe.u32(o) !== 0) return null
    const attributes = pe.u32(o + 4)
    const count = pe.u32(o + 8)
    if (attributes > 7 || count < 1 || count > MAX_BASES) return null
    const array = pe.offsetOf(pe.u32(o + 12), count * 4)
    if (array < 0) return null
    const bases: Bcd[] = []
    for (let i = 0; i < count; i++) {
      const bcd = readBcd(pe.u32(array + i * 4))
      if (bcd === null || bcd.numContainedBases >= count - i) return null
      bases.push(bcd)
    }
    return { attributes, bases }
  }

  return (va) => {
    let chd = cache.get(va)
    if (chd === undefined) {
      chd = read(va)
      cache.set(va, chd)
    }
    return chd
  }
}

/** CompleteObjectLocator { signature, offset, cdOffset, pTypeDescriptor, pClassDescriptor } */
function findCols(pe: PeImage, typeDescriptors: Map<number, string>, chdOf: (va: number) => Chd | null): Map<number, Col> {
  const cols = new Map<number, Col>()
  for (const s of pe.sections) {
    if (s.executable) continue
    for (let at = 0; at + 20 <= s.size; at += 4) {
      const o = s.rawOffset + at
      if (pe.u32(o) !== 0) continue
      const typeDescriptorVa = pe.u32(o + 12)
      if (!typeDescriptors.has(typeDescriptorVa)) continue
      const chd = chdOf(pe.u32(o + 16))
      if (chd === null || chd.bases[0].typeDescriptorVa !== typeDescriptorVa) continue
      cols.set(s.va + at, { va: s.va + at, offset: pe.u32(o + 4), typeDescriptorVa, chd })
    }
  }
  return cols
}

interface Walk {
  va: number
  col: Col
  slots: number[]
  /** The table provably cannot be longer: a non-code value or another table follows */
  closed: boolean
}

/** Runs of code pointers, ending only where they certainly must */
function walkTables(pe: PeImage, starts: Map<number, Col>): Walk[] {
  return [...starts].map(([va, col]) => {
    const slots: number[] = []
    for (let at = va; at === va || !starts.has(at); at += 4) {
      const o = pe.offsetOf(at)
      if (o < 0 || !pe.isCode(pe.u32(o))) break
      slots.push(pe.u32(o))
    }
    return { va, col, slots, closed: true }
  })
}

/** Padding, a return or a jump before it, or 16 byte alignment */
function looksLikeFunctionStart(pe: PeImage, va: number): boolean {
  if (va % 16 === 0) return true
  const o = pe.offsetOf(va - 5, 6)
  if (o < 0) return false
  const b = pe.bytes
  const [far, , three, two, one] = b.subarray(o, o + 5)
  return one === 0xcc || one === 0xc3 || (three === 0xc2 && one === 0) || two === 0xeb || far === 0xe9
}

/**
 * The addresses in `wanted` that something points at. An address operand in code
 * is enough. Bare dwords in data also match text and bitmaps by accident, so
 * those count only where the slot does not look like a function.
 */
function findReferenced(pe: PeImage, wanted: Set<number>): Set<number> {
  const found = new Set<number>()
  const isCode = (va: number): boolean => pe.isCode(va)
  for (const s of pe.sections) {
    const end = s.rawOffset + s.size - 4
    for (let o = s.rawOffset; o <= end; o += s.executable ? 1 : 4) {
      const value = pe.view.getUint32(o, true)
      if (!wanted.has(value) || found.has(value)) continue
      const counts = s.executable
        ? isAddressOperand(pe.bytes, o, s.rawOffset, isCode)
        : !looksLikeFunctionStart(pe, pe.u32(pe.offsetOf(value)))
      if (counts) found.add(value)
    }
  }
  return found
}

/**
 * A class's primary vftable extends the one of the base that shares its vfptr,
 * so no base table is longer than a closed derived one.
 */
function boundByDerived(tables: Walk[]): void {
  const primary = new Map<number, Walk[]>()
  for (const table of tables) {
    if (table.col.offset !== 0) continue
    const td = table.col.typeDescriptorVa
    const list = primary.get(td)
    if (list) list.push(table)
    else primary.set(td, [table])
  }
  for (let changed = true; changed; ) {
    changed = false
    for (const derived of tables) {
      if (!derived.closed) continue
      for (const base of derived.col.chd.bases.slice(1)) {
        if (base.pdisp !== -1 || base.mdisp !== derived.col.offset) continue
        for (const table of primary.get(base.typeDescriptorVa) ?? []) {
          if (table.slots.length <= derived.slots.length) continue
          table.slots.length = derived.slots.length
          table.closed = true
          changed = true
        }
      }
    }
  }
}

/** A vftable is the run of code pointers that follows a pointer to a COL */
function findVftables(pe: PeImage, cols: Map<number, Col>): RawVftable[] {
  const starts = new Map<number, Col>()
  for (const s of pe.sections) {
    if (s.executable) continue
    for (let at = 0; at + 8 <= s.size; at += 4) {
      const col = cols.get(pe.u32(s.rawOffset + at))
      if (col && pe.isCode(pe.u32(s.rawOffset + at + 4))) starts.set(s.va + at + 4, col)
    }
  }

  const tables = walkTables(pe, starts)
  const interior = new Set<number>()
  for (const { va, slots } of tables) {
    for (let i = 1; i < slots.length; i++) interior.add(va + i * 4)
  }
  // Something pointing into a run most likely marks the start of another object
  const referenced = findReferenced(pe, interior)
  for (const table of tables) {
    for (let i = 1; i < table.slots.length; i++) {
      if (!referenced.has(table.va + i * 4)) continue
      table.slots.length = i
      table.closed = false
    }
  }
  boundByDerived(tables)
  return tables.map(({ va, col, slots }) => ({ va, col, slots }))
}

/**
 * The CRT _purecall stub reports runtime error R6025 (push 25; call). Among the
 * slot targets with that shape, the most shared one wins.
 */
export function findPurecall(pe: PeImage, vftables: RawVftable[]): number | null {
  const uses = new Map<number, number>()
  for (const table of vftables) {
    for (const slot of table.slots) uses.set(slot, (uses.get(slot) ?? 0) + 1)
  }
  let best: number | null = null
  let bestUses = 2
  for (const [va, count] of uses) {
    if (count > bestUses && hasPurecallShape(pe, va)) {
      best = va
      bestUses = count
    }
  }
  return best
}

function hasPurecallShape(pe: PeImage, va: number): boolean {
  for (let i = 0; i < 48; i++) {
    const o = pe.offsetOf(va + i, 3)
    if (o < 0) return false
    const b = pe.bytes
    // int3 padding ends the function
    if (b[o] === 0xcc && b[o + 1] === 0xcc) return false
    if (b[o] === 0x6a && b[o + 1] === 0x19 && b[o + 2] === 0xe8) return true
  }
  return false
}

export function scanRtti(pe: PeImage, onProgress?: (stage: string) => void): RttiScan {
  onProgress?.('type descriptors')
  const typeDescriptors = findTypeDescriptors(pe)
  const chdOf = chdReader(pe, typeDescriptors)
  onProgress?.('complete object locators')
  const cols = findCols(pe, typeDescriptors, chdOf)
  onProgress?.('vftables')
  const vftables = findVftables(pe, cols)
  return { typeDescriptors, cols, vftables, chdOf }
}
