import type { RttiModel, TypeInfo } from '../../core/model.ts'

export interface NsNode {
  /** scope.join('::'); empty for the global namespace */
  key: string
  name: string
  children: NsNode[]
  /** Types declared directly in this scope */
  typeIds: number[]
  /** Types in this scope and below */
  total: number
}

export interface Family {
  rootId: number
  size: number
}

export interface Index {
  model: RttiModel
  /** Direct derived types per id, sorted by name */
  derived: number[][]
  abstract: boolean[]
  keys: string[]
  byKey: Map<string, number>
  familyKeys: string[]
  familyByKey: Map<string, number>
  root: NsNode
  namespaces: Map<string, NsNode>
  /** Inheritance roots that have at least one derived type, largest first */
  families: Family[]
  sortedIds: number[]
}

/** FNV-1a, so that shared links survive renumbering between extractions. */
export function hashKey(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(16).padStart(8, '0')
}

function uniqueKeys(names: string[]): [string[], Map<string, number>] {
  const byKey = new Map<string, number>()
  const keys = names.map((name, id) => {
    let key = hashKey(name)
    for (let n = 2; byKey.has(key); n++) key = `${hashKey(name)}-${n}`
    byKey.set(key, id)
    return key
  })
  return [keys, byKey]
}

/** Breadth-first closure, excluding the start; safe against cycles. */
export function closure(start: number, next: (id: number) => readonly number[]): number[] {
  const seen = new Set([start])
  const queue = [start]
  for (let i = 0; i < queue.length; i++) {
    for (const id of next(queue[i]!)) {
      if (!seen.has(id)) {
        seen.add(id)
        queue.push(id)
      }
    }
  }
  return queue.slice(1)
}

export const ancestorsOf = (index: Index, id: number): number[] =>
  closure(id, (t) => index.model.types[t]!.bases.map((b) => b.typeId))

export const descendantsOf = (index: Index, id: number): number[] => closure(id, (t) => index.derived[t]!)

/** The inheritance roots above a type (the type itself when it has no bases). */
export function rootsOf(index: Index, id: number): number[] {
  const all = [id, ...ancestorsOf(index, id)]
  return all.filter((t) => index.model.types[t]!.bases.length === 0)
}

export const compareNames = (a: TypeInfo, b: TypeInfo): number =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id

export function buildIndex(model: RttiModel): Index {
  const { types } = model
  const sortedIds = [...types].sort(compareNames).map((t) => t.id)

  const derived: number[][] = types.map(() => [])
  for (const id of sortedIds) {
    for (const base of types[id]!.bases) {
      const list = derived[base.typeId]
      if (list && list[list.length - 1] !== id) list.push(id)
    }
  }

  const purecall = model.image.purecallVa
  const abstract = types.map(
    (t) => purecall !== null && t.vftables.some((v) => v.slots.includes(purecall)),
  )

  const [keys, byKey] = uniqueKeys(types.map((t) => t.mangled))
  const [familyKeys, familyByKey] = uniqueKeys(model.templates.map((f) => f.name))

  const root: NsNode = { key: '', name: '(global)', children: [], typeIds: [], total: 0 }
  const namespaces = new Map<string, NsNode>([['', root]])
  for (const id of sortedIds) {
    let node = root
    node.total++
    const scope = types[id]!.scope
    for (let depth = 0; depth < scope.length; depth++) {
      const key = scope.slice(0, depth + 1).join('::')
      let child = namespaces.get(key)
      if (!child) {
        child = { key, name: scope[depth]!, children: [], typeIds: [], total: 0 }
        namespaces.set(key, child)
        node.children.push(child)
      }
      node = child
      node.total++
    }
    node.typeIds.push(id)
  }
  for (const node of namespaces.values()) node.children.sort((a, b) => a.name.localeCompare(b.name))

  const families: Family[] = []
  for (const id of sortedIds) {
    if (types[id]!.bases.length === 0 && derived[id]!.length > 0) {
      families.push({ rootId: id, size: closure(id, (t) => derived[t]!).length + 1 })
    }
  }
  families.sort((a, b) => b.size - a.size)

  return { model, derived, abstract, keys, byKey, familyKeys, familyByKey, root, namespaces, families, sortedIds }
}
