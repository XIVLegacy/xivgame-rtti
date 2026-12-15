import type { BaseRef } from '../../core/model.ts'
import { ancestorsOf, descendantsOf, type Index } from './index.ts'
import { boxName, stereotypes, truncate, unqualify } from './names.ts'
import { classifyVftables } from './slots.ts'

export interface GNode {
  key: string
  typeId: number | null
  familyId: number | null
  /** Full name, for tooltips and exports */
  name: string
  label: string
  scope: string
  stereotypes: string[]
  members: string[]
  /** Template parameter names, for the generic class box */
  params: string[]
  focus: boolean
  external: boolean
  /** Derived types present in the model but not drawn */
  hidden: number
  collapsible: boolean
}

export type EdgeKind = 'generalization' | 'dependency' | 'bind'

export interface GEdge {
  from: string
  to: string
  kind: EdgeKind
  label: string
  /** A base other than the one that places the node in a tree layout */
  extra: boolean
}

export interface Graph {
  nodes: GNode[]
  edges: GEdge[]
  /** Nodes left out by the node budget or by per-node limits */
  omitted: number
}

export const typeKey = (id: number): string => `t${id}`
export const familyKey = (id: number): string => `f${id}`

const LABEL_MAX = 46
const MEMBER_MAX = 12

export function edgeLabel(base: BaseRef): string {
  const parts: string[] = []
  if (base.virtual) parts.push('<<virtual>>')
  if (base.nonPublic) parts.push('private/protected')
  return parts.join(' ')
}

export function typeNode(index: Index, id: number, patch: Partial<GNode> = {}): GNode {
  const type = index.model.types[id]!
  return {
    key: typeKey(id),
    typeId: id,
    familyId: null,
    name: type.name,
    label: truncate(boxName(type.shortName), LABEL_MAX),
    scope: truncate(type.scope.join('::'), LABEL_MAX),
    stereotypes: stereotypes(type, index.abstract[id]!),
    members: [],
    params: [],
    focus: false,
    external: false,
    hidden: 0,
    collapsible: false,
    ...patch,
  }
}

export function slotMembers(index: Index, id: number): string[] {
  const tables = classifyVftables(index, id)
  const primary = tables.find((t) => t.vftable.offset === 0) ?? tables[0]
  if (!primary) return []
  const lines = primary.slots.slice(0, MEMBER_MAX).map((s) => {
    const va = s.va.toString(16).padStart(8, '0')
    return `[${s.index}] ${s.kind === 'pure' ? 'purecall' : `sub_${va}`}  ${s.kind}`
  })
  if (primary.slots.length > MEMBER_MAX) lines.push(`... ${primary.slots.length - MEMBER_MAX} more slots`)
  return lines
}

/** Generalization edges between every pair of drawn types. */
function inheritanceEdges(index: Index, ids: Iterable<number>): GEdge[] {
  const drawn = new Set(ids)
  const edges: GEdge[] = []
  for (const id of drawn) {
    const seen = new Set<number>()
    for (const base of index.model.types[id]!.bases) {
      if (!drawn.has(base.typeId) || seen.has(base.typeId)) continue
      seen.add(base.typeId)
      edges.push({ from: typeKey(id), to: typeKey(base.typeId), kind: 'generalization', label: edgeLabel(base), extra: false })
    }
  }
  return edges
}

export interface ClassOptions {
  depth: number
  templateArgs: boolean
  slots: boolean
  /** Child limit for a type the user expanded; 0 collapses it */
  limits: ReadonlyMap<number, number>
  budget: number
}

export const CHILD_PAGE = 24
/** A variadic list can name dozens of types; the side panel lists them all. */
export const DEPENDENCY_MAX = 12

export function classGraph(index: Index, id: number, options: ClassOptions): Graph {
  const ancestors = ancestorsOf(index, id)
  const drawn = new Set([id, ...ancestors])
  const childrenShown = new Map<number, number>()
  const level = new Map([[id, 0]])
  const queue = [id]
  let omitted = 0
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]!
    const children = index.derived[at]!
    const limit = options.limits.get(at) ?? (level.get(at)! < options.depth ? CHILD_PAGE : 0)
    let shown = 0
    for (const child of children) {
      if (shown >= limit) break
      if (!drawn.has(child)) {
        if (drawn.size >= options.budget) break
        drawn.add(child)
        level.set(child, level.get(at)! + 1)
        queue.push(child)
      }
      shown++
    }
    childrenShown.set(at, shown)
    if (limit > 0) omitted += children.length - shown
  }

  const nodes = [...drawn].map((t) => {
    const shown = childrenShown.get(t)
    return typeNode(index, t, {
      focus: t === id,
      members: options.slots ? slotMembers(index, t) : [],
      hidden: shown === undefined ? 0 : index.derived[t]!.length - shown,
      collapsible: (shown ?? 0) > 0,
    })
  })
  const edges = inheritanceEdges(index, drawn)

  const template = index.model.types[id]!.template
  if (options.templateArgs && template) {
    const bound = new Map<number, string[]>()
    template.args.forEach((arg, i) => {
      for (const ref of arg.refs) bound.set(ref, [...(bound.get(ref) ?? []), `T${i + 1}`])
    })
    bound.delete(id)
    omitted += Math.max(0, bound.size - DEPENDENCY_MAX)
    for (const [ref, params] of [...bound].slice(0, DEPENDENCY_MAX)) {
      if (!drawn.has(ref)) {
        if (nodes.length >= options.budget) {
          omitted++
          continue
        }
        drawn.add(ref)
        nodes.push(typeNode(index, ref, { external: true }))
      }
      edges.push({ from: typeKey(id), to: typeKey(ref), kind: 'dependency', label: [...new Set(params)].join(', '), extra: false })
    }
  }
  return { nodes, edges, omitted }
}

export function namespaceGraph(index: Index, key: string, nested: boolean, budget: number): Graph {
  const ns = index.namespaces.get(key)
  if (!ns) return { nodes: [], edges: [], omitted: 0 }
  const members: number[] = []
  const queue = [ns]
  for (let i = 0; i < queue.length; i++) {
    members.push(...queue[i]!.typeIds)
    if (nested) queue.push(...queue[i]!.children)
  }
  const shown = members.slice(0, budget)
  const inside = new Set(shown)
  const external = new Set<number>()
  for (const id of shown) {
    for (const base of index.model.types[id]!.bases) if (!inside.has(base.typeId)) external.add(base.typeId)
  }
  const nodes = [
    ...shown.map((id) => typeNode(index, id)),
    ...[...external].map((id) => typeNode(index, id, { external: true })),
  ]
  // External bases are context only, so edges among them are left out.
  const edges = inheritanceEdges(index, [...shown, ...external]).filter(
    (e) => !external.has(Number(e.from.slice(1))),
  )
  return { nodes, edges, omitted: members.length - shown.length }
}

export interface FamilyOptions {
  budget: number
  collapsed: ReadonlySet<number>
  expanded: ReadonlySet<number>
}

/** The tree below a root. Extra edges mark multiple inheritance within it. */
export function familyGraph(index: Index, rootId: number, options: FamilyOptions): Graph {
  const members = new Set([rootId, ...descendantsOf(index, rootId)])
  const children = new Map<number, number[]>()
  const parent = new Map<number, number>()
  for (const id of index.sortedIds) {
    if (id === rootId || !members.has(id)) continue
    const primary = index.model.types[id]!.bases.find((b) => members.has(b.typeId) && b.typeId !== id)
    if (!primary) continue
    parent.set(id, primary.typeId)
    const list = children.get(primary.typeId)
    if (list) list.push(id)
    else children.set(primary.typeId, [id])
  }

  const drawn = new Set([rootId])
  const queue = [rootId]
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]!
    if (options.collapsed.has(at)) continue
    for (const child of children.get(at) ?? []) {
      if (drawn.has(child)) continue
      // An explicitly expanded node shows its children even past the budget.
      if (drawn.size >= options.budget && !options.expanded.has(at)) break
      drawn.add(child)
      queue.push(child)
    }
  }

  const nodes = queue.map((id) => {
    const kids = children.get(id) ?? []
    const shown = kids.filter((k) => drawn.has(k)).length
    return typeNode(index, id, {
      label: truncate(boxName(index.model.types[id]!.shortName), 40),
      scope: '',
      focus: id === rootId,
      hidden: kids.length - shown,
      collapsible: shown > 0 && id !== rootId,
    })
  })
  const edges = inheritanceEdges(index, drawn).map((e) => ({
    ...e,
    extra: parent.get(Number(e.from.slice(1))) !== Number(e.to.slice(1)),
  }))
  return { nodes, edges, omitted: members.size - drawn.size }
}

export const paramNames = (arity: number): string[] => Array.from({ length: arity }, (_, i) => `T${i + 1}`)

export function bindingLabel(args: readonly { text: string }[], max = 30): string {
  return `<${args.map((a, i) => `T${i + 1} -> ${truncate(a.text, max)}`).join(', ')}>`
}

export function templateGraph(index: Index, familyId: number, budget: number): Graph {
  const family = index.model.templates[familyId]
  if (!family) return { nodes: [], edges: [], omitted: 0 }
  const generic: GNode = {
    key: familyKey(familyId),
    typeId: null,
    familyId,
    name: family.name,
    label: truncate(unqualify(family.name), LABEL_MAX),
    scope: truncate(family.name.slice(0, Math.max(0, family.name.lastIndexOf('::'))), LABEL_MAX),
    stereotypes: ['template'],
    members: [],
    params: paramNames(family.arity),
    focus: true,
    external: false,
    hidden: 0,
    collapsible: false,
  }
  const shown = family.instanceIds.slice(0, budget)
  return {
    nodes: [generic, ...shown.map((id) => typeNode(index, id))],
    edges: shown.map((id) => ({
      from: typeKey(id),
      to: generic.key,
      kind: 'bind',
      label: `<<bind>> ${truncate(unqualify(bindingLabel(index.model.types[id]!.template?.args ?? [], 80)), 44)}`,
      extra: false,
    })),
    omitted: family.instanceIds.length - shown.length,
  }
}
