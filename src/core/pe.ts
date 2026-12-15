// Minimal PE32 reader: headers, sections and VA based access.

export interface Section {
  name: string
  va: number
  virtualSize: number
  rawOffset: number
  /** Bytes backed by the file and mapped, never more than virtualSize */
  size: number
  executable: boolean
}

const IMAGE_SCN_MEM_EXECUTE = 0x20000000

export class PeImage {
  readonly bytes: Uint8Array
  readonly view: DataView
  readonly imageBase: number
  readonly timestamp: number
  readonly sections: Section[]

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.view = view

    if (bytes.length < 0x40 || view.getUint16(0, true) !== 0x5a4d) throw new Error('not a PE file: no MZ header')
    const pe = view.getUint32(0x3c, true)
    if (pe + 24 > bytes.length || view.getUint32(pe, true) !== 0x4550) throw new Error('not a PE file: no PE signature')
    if (view.getUint16(pe + 4, true) !== 0x14c) throw new Error('unsupported PE: only 32-bit x86 is handled')

    const count = view.getUint16(pe + 6, true)
    this.timestamp = view.getUint32(pe + 8, true)
    const optionalSize = view.getUint16(pe + 20, true)
    const optional = pe + 24
    const table = optional + optionalSize
    if (optionalSize < 32 || table + count * 40 > bytes.length) throw new Error('truncated PE headers')
    if (view.getUint16(optional, true) !== 0x10b) throw new Error('unsupported PE: not a PE32 optional header')
    this.imageBase = view.getUint32(optional + 28, true)

    this.sections = []
    for (let i = 0; i < count; i++) {
      const h = table + i * 40
      let name = ''
      for (let c = 0; c < 8 && bytes[h + c] !== 0; c++) name += String.fromCharCode(bytes[h + c])
      const virtualSize = view.getUint32(h + 8, true)
      const rawSize = view.getUint32(h + 16, true)
      const rawOffset = view.getUint32(h + 20, true)
      const mapped = virtualSize === 0 ? rawSize : Math.min(rawSize, virtualSize)
      if (rawSize > 0 && rawOffset + mapped > bytes.length) {
        throw new Error(`truncated PE: section ${name || i} extends past the end of the file`)
      }
      this.sections.push({
        name,
        va: (this.imageBase + view.getUint32(h + 12, true)) >>> 0,
        virtualSize: virtualSize || rawSize,
        rawOffset,
        size: rawSize > 0 ? mapped : 0,
        executable: (view.getUint32(h + 36, true) & IMAGE_SCN_MEM_EXECUTE) !== 0,
      })
    }
  }

  /** File offset of [va, va + length), or -1 when the file does not back all of it */
  offsetOf(va: number, length = 4): number {
    for (const s of this.sections) {
      const delta = va - s.va
      if (delta >= 0 && delta + length <= s.size) return s.rawOffset + delta
    }
    return -1
  }

  u32(offset: number): number {
    return this.view.getUint32(offset, true)
  }

  i32(offset: number): number {
    return this.view.getInt32(offset, true)
  }

  isCode(va: number): boolean {
    for (const s of this.sections) {
      if (s.executable && va >= s.va && va - s.va < s.size) return true
    }
    return false
  }
}
