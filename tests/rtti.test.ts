import { describe, expect, it } from 'vitest'
import { extractModel } from '../src/core/extract.ts'
import type { RttiModel, TypeInfo } from '../src/core/model.ts'
import { SyntheticPe } from './synthetic-pe.ts'

const run = (pe: SyntheticPe): RttiModel => extractModel(pe.build(), 'synthetic.exe', 'none')

function get(model: RttiModel, name: string): TypeInfo {
  const found = model.types.find((t) => t.name === name)
  if (!found) throw new Error(`missing type ${name}`)
  return found
}

const bases = (model: RttiModel, name: string): string[] => get(model, name).bases.map((b) => model.types[b.typeId].name)

const owners = (model: RttiModel, name: string): [number, string | null][] =>
  get(model, name).vftables.map((v) => [v.offset, v.forTypeId === null ? null : model.types[v.forTypeId].name])

const A = '.?AVA@@'
const B = '.?AVB@@'
const C = '.?AVC@@'
const D = '.?AVD@@'
const V = '.?AVV@@'
const L = '.?AVL@@'
const R = '.?AVR@@'

describe('single inheritance', () => {
  const pe = new SyntheticPe()
  const f = pe.code()
  const g = pe.code()
  pe.hierarchy(A)
  pe.hierarchy(B, [{ type: A }])
  pe.hierarchy(C, [{ type: B, children: [{ type: A }] }])
  const va = pe.vftable(A, 0, [f])
  pe.vftable(C, 0, [f, g])
  const model = run(pe)

  it('keeps only direct bases', () => {
    expect(bases(model, 'C')).toEqual(['B'])
    expect(bases(model, 'B')).toEqual(['A'])
    expect(bases(model, 'A')).toEqual([])
  })

  it('recovers a type that only appears as a base', () => {
    expect(get(model, 'B').vftables).toEqual([])
    expect(get(model, 'B').hasHierarchy).toBe(true)
  })

  it('reads vftables and image facts', () => {
    expect(get(model, 'A').vftables).toMatchObject([{ va, offset: 0, forTypeId: null, slots: [f] }])
    expect(get(model, 'C').vftables[0].slots).toEqual([f, g])
    expect(owners(model, 'C')).toEqual([[0, 'B']])
    expect(model.image).toMatchObject({ imageBase: 0x400000, timestamp: 0x12345678, vftableCount: 2, completeObjectLocatorCount: 2 })
    expect(model.image.purecallVa).toBeNull()
  })

  it('assigns ids in name order', () => {
    expect(model.types.map((t) => t.name)).toEqual(['A', 'B', 'C'])
    model.types.forEach((t, i) => expect(t.id).toBe(i))
  })
})

describe('reconstruction without an own descriptor', () => {
  const pe = new SyntheticPe()
  const f = pe.code()
  pe.hierarchy(D, [{ type: C, mdisp: 4, children: [{ type: A, mdisp: 4 }, { type: B, mdisp: 8, attributes: 0x05 }] }], 1)
  pe.vftable(D, 0, [f])
  const model = run(pe)

  it('rebuilds bases from the subtree with relative displacements', () => {
    expect(bases(model, 'C')).toEqual(['A', 'B'])
    expect(get(model, 'C').bases.map((b) => [b.mdisp, b.virtual, b.nonPublic])).toEqual([[0, false, false], [4, false, true]])
    expect(get(model, 'C').multipleInheritance).toBe(true)
    expect(get(model, 'A').bases).toEqual([])
  })
})

describe('multiple inheritance', () => {
  const pe = new SyntheticPe()
  const f = pe.code()
  pe.hierarchy(A)
  pe.hierarchy(B)
  pe.hierarchy(C, [{ type: A }, { type: B, mdisp: 4 }], 1)
  pe.vftable(A, 0, [f])
  pe.vftable(B, 0, [f])
  pe.vftable(C, 4, [f])
  pe.vftable(C, 0, [f])
  const model = run(pe)

  it('orders bases and vftables and names each owner', () => {
    expect(bases(model, 'C')).toEqual(['A', 'B'])
    expect(get(model, 'C').bases[1]).toMatchObject({ mdisp: 4, pdisp: -1, virtual: false })
    expect(get(model, 'C').multipleInheritance).toBe(true)
    expect(owners(model, 'C')).toEqual([[0, 'A'], [4, 'B']])
  })
})

describe('virtual inheritance', () => {
  const vbase = { type: V, pdisp: 4, vdisp: 4 }
  const pe = new SyntheticPe()
  const f = pe.code()
  pe.hierarchy(V)
  pe.hierarchy(L, [vbase], 2)
  pe.hierarchy(R, [vbase], 2)
  pe.hierarchy(D, [{ type: L, children: [vbase] }, { type: R, mdisp: 8, children: [vbase] }], 3)
  pe.vftable(V, 0, [f])
  pe.vftable(D, 0, [f])
  pe.vftable(D, 8, [f])
  pe.vftable(D, 20, [f])
  const model = run(pe)

  it('marks the virtual edges only', () => {
    expect(get(model, 'L').bases).toMatchObject([{ virtual: true, pdisp: 4, vdisp: 4 }])
    expect(bases(model, 'D')).toEqual(['L', 'R'])
    expect(get(model, 'D').bases.map((b) => b.virtual)).toEqual([false, false])
    expect(get(model, 'D')).toMatchObject({ multipleInheritance: true, virtualInheritance: true })
  })

  it('resolves the single virtual base vftable', () => {
    expect(owners(model, 'D')).toEqual([[0, 'L'], [8, 'R'], [20, 'V']])
  })
})

describe('vftable extent and purecall', () => {
  const pe = new SyntheticPe()
  const f = pe.code()
  const purecall = pe.code(0x6a, 0x19, 0xe8, 0, 0, 0, 0, 0x59, 0xc3)
  pe.hierarchy(A)
  pe.hierarchy(B)
  pe.hierarchy(C)
  const cut = pe.vftable(A, 0, [f, f, purecall, f])
  pe.reference(cut)
  pe.reference(cut + 12)
  // A call displacement that happens to spell the address of the second slot
  const first = pe.vftable(B, 0, [purecall, purecall], true)
  pe.reference(first + 4, 0xe8)
  const second = pe.vftable(C, 0, [purecall])
  const model = run(pe)

  it('stops at an address referenced by code', () => {
    expect(get(model, 'A').vftables[0].slots).toEqual([f, f, purecall])
  })

  it('stops at the locator pointer of the next vftable', () => {
    expect(second).toBeGreaterThan(first)
    expect(get(model, 'B').vftables[0].slots).toEqual([purecall, purecall])
  })

  it('identifies the _purecall stub', () => {
    expect(model.image.purecallVa).toBe(purecall)
  })
})

describe('what ends a vftable', () => {
  const imm = (va: number): number[] => [va & 0xff, (va >>> 8) & 0xff, (va >>> 16) & 0xff, va >>> 24]
  const slots = (table: (pe: SyntheticPe, f: number) => number[], use: (pe: SyntheticPe, va: number) => void): number => {
    const pe = new SyntheticPe()
    const f = pe.code()
    pe.hierarchy(A)
    const va = pe.vftable(A, 0, table(pe, f))
    use(pe, va)
    return get(run(pe), 'A').vftables[0].slots.length
  }
  const four = (_: SyntheticPe, f: number): number[] => [f, f, f, f]

  it('ignores an immediate that straddles two instructions', () => {
    // cmp byte [eax+disp32], 0 where the last displacement byte reads as mov esi, imm32
    expect(slots(four, (pe, va) => pe.code(0x80, 0xb8, 0xbe, ...imm(va + 8), 0xc3))).toBe(4)
  })

  it('stops where code reads, but not where it calls through the slot', () => {
    expect(slots(four, (pe, va) => pe.code(0xf3, 0x0f, 0x10, 0x05, ...imm(va + 8), 0xc3))).toBe(2)
    expect(slots(four, (pe, va) => pe.code(0xff, 0x15, ...imm(va + 8), 0xc3))).toBe(4)
  })

  it('treats a constant in arithmetic as a number', () => {
    expect(slots(four, (pe, va) => pe.code(0x81, 0xf1, ...imm(va + 8), 0xc3))).toBe(4)
  })

  it('counts a data pointer only where the slot is not a function', () => {
    const text = (pe: SyntheticPe, f: number): number[] => [f, f, pe.code(0x90, 0x90, 0x90, 0x90) + 1, f]
    expect(slots(text, (pe, va) => pe.pointer(va + 8))).toBe(2)
    expect(slots(four, (pe, va) => pe.pointer(va + 8))).toBe(4)
  })

  it('never leaves a base table longer than a derived one', () => {
    const pe = new SyntheticPe()
    const f = pe.code()
    pe.hierarchy(A)
    pe.hierarchy(B, [{ type: A }])
    pe.vftable(A, 0, [f, f, f])
    pe.vftable(B, 0, [f, f])
    expect(get(run(pe), 'A').vftables[0].slots).toHaveLength(2)
  })
})

describe('owner of a secondary vftable', () => {
  it('is not an empty-handed base nested in another branch', () => {
    const pe = new SyntheticPe()
    const f = pe.code()
    const P = '.?AVP@@'
    pe.hierarchy(P, [{ type: B, mdisp: 4 }])
    pe.hierarchy(C, [{ type: P, children: [{ type: B, mdisp: 4 }] }, { type: A, mdisp: 4 }], 1)
    pe.vftable(P, 0, [f])
    pe.vftable(C, 0, [f])
    pe.vftable(C, 4, [f])
    expect(owners(run(pe), 'C')).toEqual([[0, 'P'], [4, 'A']])
  })
})

describe('templates', () => {
  const pe = new SyntheticPe()
  pe.hierarchy(A)
  pe.hierarchy('.?AV?$Box@VA@@@@')
  pe.hierarchy('.?AV?$Box@H@@')
  pe.vftable(A, 0, [pe.code()])
  pe.vftable('.?AV?$Box@VA@@@@', 0, [pe.code()])
  pe.vftable('.?AV?$Box@H@@', 0, [pe.code()])
  const model = run(pe)

  it('groups instances into a family and links argument types', () => {
    expect(model.templates).toMatchObject([{ id: 0, name: 'Box', arity: 1 }])
    expect(model.templates[0].instanceIds).toHaveLength(2)
    expect(get(model, 'Box<A>').template!.args[0].refs).toEqual([get(model, 'A').id])
    expect(get(model, 'Box<int>').template!.args[0].refs).toEqual([])
  })
})

describe('hashed over-long names', () => {
  const hashed = `.?AU?$Long@${'V'.repeat(20)}0123456789abcdef0123456789abcdef`
  const pe = new SyntheticPe()
  pe.hierarchy(hashed)
  pe.vftable(hashed, 0, [pe.code()])
  const model = run(pe)

  it('keeps the type and its vftable', () => {
    expect(model.types).toMatchObject([{ mangled: hashed, kind: 'struct' }])
    expect(model.types[0].vftables).toHaveLength(1)
  })
})

describe('input handling', () => {
  const pe = new SyntheticPe()
  pe.hierarchy(A)
  pe.vftable(A, 0, [pe.code()])
  const image = pe.build()

  it('accepts a view with a byte offset and is deterministic', () => {
    const padded = new Uint8Array(image.length + 3)
    padded.set(image, 3)
    expect(extractModel(padded.subarray(3), 'synthetic.exe', 'none')).toEqual(extractModel(image, 'synthetic.exe', 'none'))
  })

  it('rejects a truncated image and one without RTTI', () => {
    for (const length of [0x400, 0x900, 0x2400, image.length - 1]) {
      expect(() => extractModel(image.subarray(0, length), 'x', 'none')).toThrow(/truncated PE/)
    }
    expect(() => extractModel(new SyntheticPe().build(), 'x', 'none')).toThrow(/no MSVC RTTI/)
  })

  it('rejects a file that is not a PE image', () => {
    expect(() => extractModel(new Uint8Array(128), 'x', 'none')).toThrow(/not a PE file/)
  })
})

describe('over-long names', () => {
  it('join the only family with the same last segment', () => {
    const pe = new SyntheticPe()
    const f = pe.code()
    const whole = '.?AU?$Box@H@Ns@@'
    const cut = `.?AU?$Box@HUVeryLong${'0'.repeat(32)}`
    for (const name of [whole, cut]) {
      pe.hierarchy(name)
      pe.vftable(name, 0, [f])
    }
    const model = run(pe)
    expect(model.templates.map((t) => t.name)).toEqual(['Ns::Box'])
    expect(model.templates[0].instanceIds).toHaveLength(2)
    expect(model.types.every((t) => t.template?.familyId === 0)).toBe(true)
  })
})
