// Builds a tiny PE32 image with hand laid out MSVC RTTI. Nothing comes from a real binary.

const IMAGE_BASE = 0x400000
const SECTION = 0x2000

export interface BaseNode {
  type: string
  mdisp?: number
  pdisp?: number
  vdisp?: number
  attributes?: number
  /** Preorder children, as they appear inside the deriving class's array */
  children?: BaseNode[]
}

const flatten = (nodes: BaseNode[]): BaseNode[] => nodes.flatMap((n) => [n, ...flatten(n.children ?? [])])

class Region {
  readonly data = new Uint8Array(SECTION)
  readonly view = new DataView(this.data.buffer)
  readonly va: number
  private used = 0

  constructor(va: number) {
    this.va = va
  }

  reserve(length: number): number {
    const at = this.used
    this.used = (at + length + 3) & ~3
    if (this.used > SECTION) throw new Error('synthetic section overflow')
    return this.va + at
  }

  set(va: number, ...words: number[]): void {
    words.forEach((w, i) => this.view.setUint32(va - this.va + i * 4, w >>> 0, true))
  }

  words(...words: number[]): number {
    const va = this.reserve(words.length * 4)
    this.set(va, ...words)
    return va
  }
}

export class SyntheticPe {
  private readonly text = new Region(IMAGE_BASE + 0x1000)
  private readonly rdata = new Region(IMAGE_BASE + 0x3000)
  private readonly data = new Region(IMAGE_BASE + 0x5000)
  private readonly typeInfoVftable = this.rdata.words(0)
  private readonly types = new Map<string, number>()
  private readonly chds = new Map<string, number>()

  constructor() {
    // int3 padding between functions, as the linker leaves it
    this.text.data.fill(0xcc)
  }

  /** A bare dword in .data */
  pointer(value: number): void {
    this.data.words(value)
  }

  /** Emits machine code (default: a single ret) and returns its VA */
  code(...bytes: number[]): number {
    const body = bytes.length > 0 ? bytes : [0xc3]
    const va = this.text.reserve(body.length + 2)
    this.text.data.set(body, va - this.text.va)
    return va
  }

  /** Code holding a data address at an odd alignment, by default as mov eax, imm32 */
  reference(va: number, ...opcode: number[]): void {
    const prefix = opcode.length > 0 ? opcode : [0xb8]
    this.code(0x90, ...prefix, va & 0xff, (va >>> 8) & 0xff, (va >>> 16) & 0xff, va >>> 24, 0xc3)
  }

  type(mangled: string): number {
    let va = this.types.get(mangled)
    if (va === undefined) {
      va = this.data.reserve(8 + mangled.length + 1)
      this.data.set(va, this.typeInfoVftable, 0)
      this.data.data.set(new TextEncoder().encode(mangled), va + 8 - this.data.va)
      this.types.set(mangled, va)
    }
    return va
  }

  /**
   * ClassHierarchyDescriptor for `mangled`. A base whose descriptor was already
   * emitted gets BCD_HASPCHD and a pointer to it.
   */
  hierarchy(mangled: string, bases: BaseNode[] = [], attributes = 0): number {
    const nodes = flatten([{ type: mangled, children: bases }])
    const chd = this.rdata.reserve(16)
    this.chds.set(mangled, chd)
    const bcds = nodes.map((node) => {
      const own = this.chds.get(node.type)
      const flags = (node.attributes ?? 0) | (own === undefined ? 0 : 0x40)
      const words = [
        this.type(node.type),
        flatten(node.children ?? []).length,
        node.mdisp ?? 0,
        node.pdisp ?? -1,
        node.vdisp ?? 0,
        flags,
      ]
      return this.rdata.words(...words, ...(own === undefined ? [] : [own]))
    })
    const array = this.rdata.words(...bcds)
    this.rdata.set(chd, 0, attributes, nodes.length, array)
    return chd
  }

  /** COL, the pointer to it, then the slots and a zero terminator unless `open` */
  vftable(mangled: string, offset: number, slots: number[], open = false): number {
    const chd = this.chds.get(mangled)
    if (chd === undefined) throw new Error(`no hierarchy for ${mangled}`)
    const col = this.rdata.words(0, offset, 0, this.type(mangled), chd)
    const head = this.rdata.words(col, ...slots, ...(open ? [] : [0]))
    return head + 4
  }

  build(): Uint8Array {
    const sections = [
      { name: '.text', region: this.text, characteristics: 0x60000020 },
      { name: '.rdata', region: this.rdata, characteristics: 0x40000040 },
      { name: '.data', region: this.data, characteristics: 0xc0000040 },
    ]
    const headerSize = 0x400
    const out = new Uint8Array(headerSize + sections.length * SECTION)
    const view = new DataView(out.buffer)
    const pe = 0x80
    const optionalSize = 0xe0
    view.setUint16(0, 0x5a4d, true)
    view.setUint32(0x3c, pe, true)
    view.setUint32(pe, 0x4550, true)
    view.setUint16(pe + 4, 0x14c, true)
    view.setUint16(pe + 6, sections.length, true)
    view.setUint32(pe + 8, 0x12345678, true)
    view.setUint16(pe + 20, optionalSize, true)
    view.setUint16(pe + 24, 0x10b, true)
    view.setUint32(pe + 24 + 28, IMAGE_BASE, true)
    sections.forEach(({ name, region, characteristics }, i) => {
      const h = pe + 24 + optionalSize + i * 40
      const raw = headerSize + i * SECTION
      out.set(new TextEncoder().encode(name), h)
      view.setUint32(h + 8, SECTION, true)
      view.setUint32(h + 12, region.va - IMAGE_BASE, true)
      view.setUint32(h + 16, SECTION, true)
      view.setUint32(h + 20, raw, true)
      view.setUint32(h + 36, characteristics, true)
      out.set(region.data, raw)
    })
    return out
  }
}
