// Turns a PE image into the RttiModel. Runs in node and in a browser worker.
import { demangleTypeName, type DemangledType } from './demangle.ts'
import { SCHEMA_VERSION, type BaseRef, type RttiModel, type TemplateFamily, type TypeInfo, type TypeKind, type Vftable } from './model.ts'
import { PeImage } from './pe.ts'
import {
  BCD_AMBIGUOUS,
  BCD_NOTVISIBLE,
  BCD_PRIVORPROTBASE,
  CHD_AMBIGUOUS,
  CHD_MULTINH,
  CHD_VIRTINH,
  findPurecall,
  HASHED_NAME,
  scanRtti,
  type Bcd,
  type Chd,
  type RttiScan,
} from './rtti.ts'

interface Base extends Omit<BaseRef, 'typeId'> {
  typeDescriptorVa: number
}

interface Hierarchy {
  attributes: number
  bases: Base[]
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** Indexes of the direct bases of the preorder entry at `root` */
function directChildren(bases: Bcd[], root: number): number[] {
  const out: number[] = []
  const end = Math.min(bases.length, root + 1 + bases[root].numContainedBases)
  for (let i = root + 1; i < end; i += 1 + bases[i].numContainedBases) out.push(i)
  return out
}

function toBase(child: Bcd, parent: Bcd): Base {
  // Inside a virtual base the whole subtree shares the parent's vbtable path
  const samePath = child.pdisp === parent.pdisp && (child.pdisp === -1 || child.vdisp === parent.vdisp)
  return {
    typeDescriptorVa: child.typeDescriptorVa,
    mdisp: samePath ? child.mdisp - parent.mdisp : child.mdisp,
    pdisp: samePath ? -1 : child.pdisp,
    vdisp: samePath ? 0 : child.vdisp,
    attributes: child.attributes,
    virtual: !samePath && child.pdisp !== -1,
    nonPublic: (child.attributes & (BCD_NOTVISIBLE | BCD_PRIVORPROTBASE)) !== 0,
  }
}

function fromChd(chd: Chd): Hierarchy {
  const self: Bcd = { ...chd.bases[0], mdisp: 0, pdisp: -1, vdisp: 0 }
  return {
    attributes: chd.attributes,
    bases: directChildren(chd.bases, 0).map((i) => toBase(chd.bases[i], self)),
  }
}

/** For a type with no descriptor of its own: read its subtree in a deriving class */
function fromSubtree(bases: Bcd[], root: number): Hierarchy {
  const direct = directChildren(bases, root).map((i) => toBase(bases[i], bases[root]))
  let attributes = 0
  const end = root + 1 + bases[root].numContainedBases
  for (let i = root; i < end; i++) {
    const children = directChildren(bases, i)
    if (children.length > 1) attributes |= CHD_MULTINH
    for (const c of children) {
      if (toBase(bases[c], bases[i]).virtual) attributes |= CHD_VIRTINH
      if (bases[c].attributes & BCD_AMBIGUOUS) attributes |= CHD_AMBIGUOUS
    }
  }
  return { attributes, bases: direct }
}

function collectHierarchies(scan: RttiScan): Map<number, Hierarchy> {
  const out = new Map<number, Hierarchy>()
  const arrays = new Set<Chd>()
  const queue: Chd[] = []
  const visit = (chd: Chd): void => {
    if (arrays.has(chd)) return
    arrays.add(chd)
    queue.push(chd)
  }
  const add = (chd: Chd): void => {
    const td = chd.bases[0].typeDescriptorVa
    if (!out.has(td)) out.set(td, fromChd(chd))
    visit(chd)
  }

  for (const col of scan.cols.values()) add(col.chd)
  // queue grows while it is walked
  for (let q = 0; q < queue.length; q++) {
    for (const bcd of queue[q].bases) {
      if (bcd.classDescriptorVa === null) continue
      const chd = scan.chdOf(bcd.classDescriptorVa)
      if (chd !== null && chd.bases[0].typeDescriptorVa === bcd.typeDescriptorVa) add(chd)
    }
  }
  for (const chd of queue) {
    for (let i = 1; i < chd.bases.length; i++) {
      const td = chd.bases[i].typeDescriptorVa
      if (!out.has(td)) out.set(td, fromSubtree(chd.bases, i))
    }
  }
  return out
}

const KINDS: Record<string, TypeKind> = { T: 'union', U: 'struct', V: 'class', W: 'enum' }

function demangle(mangled: string): DemangledType {
  try {
    return demangleTypeName(mangled)
  } catch {
    // Unsupported spelling: keep the type under its mangled name
    const kind = KINDS[mangled[3]] ?? 'class'
    return { kind, name: mangled, scope: [], shortName: mangled, template: null }
  }
}

/** Skips empty bases, which can share an offset but never own a vftable */
function subtreeIsPolymorphic(bases: Bcd[], root: number, polymorphic: Set<number>): boolean {
  const end = Math.min(bases.length, root + 1 + bases[root].numContainedBases)
  for (let i = root; i < end; i++) {
    if (polymorphic.has(bases[i].typeDescriptorVa)) return true
  }
  return false
}

/**
 * A class with a polymorphic non-virtual base puts one at offset 0. So when no
 * direct base sits there, none of its direct bases has a vftable. Vendor
 * interfaces can lack a vftable in the image and still be polymorphic, which
 * is why absence alone proves nothing.
 */
function nonPolymorphicTypes(chds: Iterable<Chd>, polymorphic: Set<number>): Set<number> {
  const out = new Set<number>()
  for (const chd of chds) {
    for (let at = 0; at < chd.bases.length; at++) {
      const parent = chd.bases[at]
      const direct = directChildren(chd.bases, at)
        .map((i) => toBase(chd.bases[i], parent))
        .filter((b) => !b.virtual)
      if (direct.some((b) => b.mdisp === 0)) continue
      for (const b of direct) {
        if (!polymorphic.has(b.typeDescriptorVa)) out.add(b.typeDescriptorVa)
      }
    }
  }
  return out
}

/**
 * The base subobject owning the vftable at `offset`. Virtual base positions live
 * in vbtables, so only the unambiguous single virtual base case is resolved.
 */
function ownerOf(
  chd: Chd,
  offset: number,
  offsets: number[],
  polymorphic: Set<number>,
  nonPolymorphic: Set<number>,
): number | null {
  const candidates: number[] = []
  const virtualBases = new Set<number>()
  const placed = new Set<number>()
  for (let i = 1; i < chd.bases.length; i++) {
    const b = chd.bases[i]
    if (b.pdisp === -1) {
      placed.add(b.mdisp)
      if (b.mdisp === offset) candidates.push(i)
    } else if (polymorphic.has(b.typeDescriptorVa)) {
      virtualBases.add(b.typeDescriptorVa)
    }
  }
  // Preorder puts the most derived candidate first
  if (candidates.length > 0) {
    const owner =
      candidates.find((i) => subtreeIsPolymorphic(chd.bases, i, polymorphic)) ??
      candidates.find((i) => !nonPolymorphic.has(chd.bases[i].typeDescriptorVa))
    return owner === undefined ? null : chd.bases[owner].typeDescriptorVa
  }

  const unplaced = offsets.filter((o) => o !== 0 && !placed.has(o))
  // A virtual base that brings its own virtual bases would make two candidates
  if (virtualBases.size === 1 && unplaced.length === 1 && unplaced[0] === offset) {
    return [...virtualBases][0]
  }
  return null
}

export function extractModel(
  bytes: Uint8Array,
  fileName: string,
  sha256: string,
  onProgress?: (stage: string) => void,
): RttiModel {
  onProgress?.('headers')
  const pe = new PeImage(bytes)
  const scan = scanRtti(pe, onProgress)
  if (scan.typeDescriptors.size === 0) throw new Error('no MSVC RTTI type descriptors found in this executable')
  const hierarchies = collectHierarchies(scan)

  onProgress?.('names')
  const named = [...scan.typeDescriptors].map(([va, mangled]) => ({ va, mangled, info: demangle(mangled) }))
  named.sort((a, b) => compare(a.info.name, b.info.name) || compare(a.mangled, b.mangled) || a.va - b.va)

  const idByVa = new Map<number, number>()
  const idsByName = new Map<string, number[]>()
  named.forEach(({ va, info }, id) => {
    idByVa.set(va, id)
    const ids = idsByName.get(info.name)
    if (ids) ids.push(id)
    else idsByName.set(info.name, [id])
  })

  onProgress?.('hierarchy')
  const types: TypeInfo[] = named.map(({ va, mangled, info }, id) => {
    const h = hierarchies.get(va)
    const attributes = h?.attributes ?? 0
    return {
      id,
      mangled,
      name: info.name,
      kind: info.kind,
      scope: info.scope,
      shortName: info.shortName,
      typeDescriptorVa: va,
      bases: (h?.bases ?? []).map(({ typeDescriptorVa, ...base }) => ({ typeId: idByVa.get(typeDescriptorVa)!, ...base })),
      vftables: [],
      multipleInheritance: (attributes & CHD_MULTINH) !== 0,
      virtualInheritance: (attributes & CHD_VIRTINH) !== 0,
      ambiguous: (attributes & CHD_AMBIGUOUS) !== 0,
      hasHierarchy: h !== undefined,
      template: null,
    }
  })

  const offsetsByType = new Map<number, number[]>()
  for (const { col } of scan.vftables) {
    const offsets = offsetsByType.get(col.typeDescriptorVa)
    if (!offsets) offsetsByType.set(col.typeDescriptorVa, [col.offset])
    else if (!offsets.includes(col.offset)) offsets.push(col.offset)
  }
  const polymorphic = new Set(offsetsByType.keys())
  const nonPolymorphic = nonPolymorphicTypes(
    scan.vftables.map((v) => v.col.chd),
    polymorphic,
  )
  for (const { va, col, slots } of scan.vftables) {
    const owner = ownerOf(col.chd, col.offset, offsetsByType.get(col.typeDescriptorVa)!, polymorphic, nonPolymorphic)
    const table: Vftable = {
      va,
      colVa: col.va,
      offset: col.offset,
      forTypeId: owner === null ? null : idByVa.get(owner)!,
      slots,
    }
    types[idByVa.get(col.typeDescriptorVa)!].vftables.push(table)
  }
  for (const type of types) type.vftables.sort((a, b) => a.offset - b.offset || a.va - b.va)

  onProgress?.('templates')
  const byBase = new Map<string, number[]>()
  named.forEach(({ info }, id) => {
    if (!info.template) return
    const ids = byBase.get(info.template.base)
    if (ids) ids.push(id)
    else byBase.set(info.template.base, [id])
  })
  // A truncated name has lost its namespaces: adopt the only family with the same last segment
  for (const [base, ids] of byBase) {
    if (base.includes('::') || !ids.every((id) => HASHED_NAME.test(named[id].mangled))) continue
    const full = [...byBase.keys()].filter((key) => key.endsWith(`::${base}`))
    if (full.length !== 1) continue
    byBase.get(full[0])!.push(...ids)
    byBase.get(full[0])!.sort((a, b) => a - b)
    byBase.delete(base)
  }
  const templates: TemplateFamily[] = [...byBase.keys()].sort(compare).map((name, familyId) => {
    const instanceIds = byBase.get(name)!
    let arity = 0
    for (const id of instanceIds) {
      const args = named[id].info.template!.args
      arity = Math.max(arity, args.length)
      types[id].template = {
        familyId,
        args: args.map((arg) => ({
          kind: arg.kind,
          text: arg.text,
          refs: [...new Set(arg.mentions.flatMap((m) => idsByName.get(m) ?? []))].sort((a, b) => a - b),
        })),
      }
    }
    return { id: familyId, name, arity, instanceIds }
  })

  return {
    schema: SCHEMA_VERSION,
    image: {
      fileName,
      size: bytes.length,
      sha256,
      imageBase: pe.imageBase,
      timestamp: pe.timestamp,
      vftableCount: scan.vftables.length,
      completeObjectLocatorCount: scan.cols.size,
      purecallVa: findPurecall(pe, scan.vftables),
    },
    types,
    templates,
  }
}
