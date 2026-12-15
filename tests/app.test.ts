import { describe, expect, it } from 'vitest'
import { fixtureModel } from '../src/app/fixture.ts'
import { autoDirection, toElk } from '../src/app/logic/elk.ts'
import { escapeMermaid, escapePlantUml, mermaidLimit, toMermaid, toPlantUml } from '../src/app/logic/export.ts'
import { classGraph, familyGraph, namespaceGraph, templateGraph, type ClassOptions } from '../src/app/logic/graph.ts'
import { ancestorsOf, buildIndex, closure, descendantsOf } from '../src/app/logic/index.ts'
import { truncate } from '../src/app/logic/names.ts'
import { formatRoute, parseRoute } from '../src/app/logic/hash.ts'
import { templateScene, treeScene } from '../src/app/logic/scene.ts'
import { buildSearch, search } from '../src/app/logic/search.ts'
import { classifyVftables } from '../src/app/logic/slots.ts'
import { treemap } from '../src/app/logic/treemap.ts'
import { validateModel } from '../src/app/logic/validate.ts'
import { bestWindow } from '../src/app/logic/view.ts'

const model = fixtureModel()
const index = buildIndex(model)
const id = (name: string): number => {
  const type = model.types.find((t) => t.name === name)
  if (!type) throw new Error(name)
  return type.id
}
const names = (ids: readonly number[]): string[] => ids.map((i) => model.types[i]!.shortName).sort()
const options: ClassOptions = { depth: 1, templateArgs: false, slots: false, limits: new Map(), budget: 100 }
const widget = id('Demo::UI::Widget')

describe('derivation', () => {
  it('walks ancestors and descendants once each', () => {
    expect(names(ancestorsOf(index, widget))).toEqual(['IDrawable', 'IListener', 'Node', 'Object'])
    expect(descendantsOf(index, widget)).toHaveLength(13)
  })

  it('terminates on a cycle', () => {
    expect(closure(0, (n) => [(n + 1) % 3])).toEqual([1, 2])
  })

  it('marks types with a pure slot as abstract', () => {
    expect(index.abstract[id('Demo::Object')]).toBe(true)
    expect(index.abstract[id('Demo::UI::Button')]).toBe(false)
  })

  it('counts namespaces and orders inheritance families by size', () => {
    expect(index.root.total).toBe(model.types.length)
    expect(index.namespaces.get('Demo::UI')?.typeIds).toHaveLength(14)
    expect(model.types[index.families[0]!.rootId]!.shortName).toBe('Object')
    expect(index.byKey.size).toBe(model.types.length)
  })
})

describe('vftable classification', () => {
  const kinds = (type: string, table = 0): string[] => classifyVftables(index, id(type))[table]!.slots.map((s) => s.kind)

  it('compares with the primary base by address', () => {
    expect(kinds('Demo::Node')).toEqual(['overridden', 'inherited', 'overridden', 'new'])
    expect(kinds('Demo::UI::Widget')).toEqual(['overridden', 'inherited', 'inherited', 'inherited', 'new'])
  })

  it('compares a secondary vftable with the base at its offset', () => {
    const table = classifyVftables(index, widget)[2]!
    expect(table.comparedWith).toBe(id('Demo::Gfx::IDrawable'))
    expect(table.slots.map((s) => s.kind)).toEqual(['overridden', 'pure'])
  })

  it('treats every slot of a root as new or pure', () => {
    expect(kinds('Demo::Object')).toEqual(['new', 'new', 'pure'])
  })
})

describe('graphs', () => {
  it('draws all ancestors and descendants to the depth', () => {
    const graph = classGraph(index, widget, options)
    expect(graph.nodes).toHaveLength(17)
    expect(graph.nodes.find((n) => n.label === 'Button')?.hidden).toBe(1)
    expect(classGraph(index, widget, { ...options, depth: 2 }).nodes).toHaveLength(18)
    expect(graph.edges.find((e) => e.label === 'private/protected')).toBeDefined()
  })

  it('honours the node budget and collapse', () => {
    const small = classGraph(index, widget, { ...options, budget: 8 })
    expect(small.nodes).toHaveLength(8)
    expect(small.omitted).toBe(9)
    const closed = classGraph(index, widget, { ...options, limits: new Map([[widget, 0]]) })
    expect(closed.nodes).toHaveLength(5)
    expect(closed.nodes.find((n) => n.focus)?.hidden).toBe(12)
  })

  it('adds template argument dependencies on request', () => {
    const graph = classGraph(index, id('Demo::Holder<Demo::UI::Button>'), { ...options, templateArgs: true })
    expect(graph.edges.filter((e) => e.kind === 'dependency')).toMatchObject([{ label: 'T1' }])
  })

  it('shows immediate external bases of a namespace only', () => {
    const graph = namespaceGraph(index, 'Demo::UI', false, 100)
    expect(graph.nodes.filter((n) => n.external).map((n) => n.label).sort()).toEqual(['IDrawable', 'IListener', 'Node'])
    expect(graph.edges.every((e) => !graph.nodes.find((n) => n.key === e.from)!.external)).toBe(true)
  })

  it('builds a family tree with one placing edge per node and extras', () => {
    const graph = familyGraph(index, id('Demo::Object'), { budget: 100, collapsed: new Set(), expanded: new Set() })
    expect(graph.edges.filter((e) => !e.extra)).toHaveLength(graph.nodes.length - 1)
    const scene = treeScene(graph)
    expect(scene.nodes).toHaveLength(graph.nodes.length)
    const spots = new Set(scene.nodes.map((n) => `${n.x},${n.y}`))
    expect(spots.size).toBe(scene.nodes.length)
  })

  it('binds each instantiation to the generic class', () => {
    const family = model.templates.find((f) => f.name === 'Demo::FixedArray')!
    const graph = templateGraph(index, family.id, 10)
    expect(graph.nodes[0]!.params).toEqual(['T1', 'T2'])
    expect(graph.edges[0]!.label).toBe('<<bind>> <T1 -> int, T2 -> 16>')
    expect(templateScene(graph).edges[0]!.points).toHaveLength(4)
  })

  it('switches to a horizontal layout for wide fan-out', () => {
    const graph = classGraph(index, widget, options)
    expect(autoDirection(graph)).toBe('LEFT')
    expect(toElk(graph, 'LEFT').children).toHaveLength(graph.nodes.length)
  })
})

describe('exporters', () => {
  const graph = classGraph(index, id('Demo::Holder<Demo::UI::Button>'), { ...options, templateArgs: true, slots: true })

  it('escapes template punctuation', () => {
    expect(escapePlantUml('A<B__c>')).toBe('A<U+003C>B<U+005F><U+005F>c<U+003E>')
    expect(escapeMermaid('A<B::c>')).toBe('A#lt;B#58;#58;c#gt;')
  })

  it('writes PlantUML with base <|-- derived', () => {
    const text = toPlantUml(graph)
    expect(text).toContain('"Demo::Holder<U+003C>Demo::UI::Button<U+003E> "')
    expect(text).toContain(`t${id('Demo::Object')} <|-- t${id('Demo::Holder<Demo::UI::Button>')}`)
    expect(text.startsWith('@startuml')).toBe(true)
    expect(text.trimEnd().endsWith('@enduml')).toBe(true)
  })

  it('writes Mermaid with base <|-- derived and no raw angle brackets in names', () => {
    const text = toMermaid(graph)
    expect(text).toContain(`t${id('Demo::Object')} <|-- t${id('Demo::Holder<Demo::UI::Button>')}`)
    expect(text).toContain('#lt;Demo#58;#58;UI#58;#58;Button#gt;')
    expect(text).not.toContain('Holder<')
  })

  it('keeps PlantUML from reading a closing bracket as generics, and caps long names', () => {
    expect(toPlantUml(graph)).toContain('<U+003E> " as t')
    const long = { ...graph, nodes: [{ ...graph.nodes[0]!, name: `A<${'x'.repeat(6000)}>` }] }
    const line = toPlantUml(long).split('\n').find((l) => l.startsWith('class'))!
    expect(line.length).toBeLessThan(700)
    expect(line).toContain('<U+003E> " as t')
  })

  it('places bases first in both formats', () => {
    expect(toMermaid(graph)).toContain('direction TB')
    expect(toMermaid(graph, true)).toContain('direction LR')
    const family = model.templates.find((f) => f.name === 'Demo::FixedArray')!
    expect(toPlantUml(templateGraph(index, family.id, 10))).toMatch(/^f\d+ <\.\. t\d+/m)
  })

  it('says when stock Mermaid will refuse the file', () => {
    expect(mermaidLimit('x', 500)).toBeNull()
    expect(mermaidLimit('x'.repeat(50_001), 501)).toMatch(/maxTextSize.*maxEdges/)
  })

  it('keeps our stereotypes literal and escapes the bindings', () => {
    const family = model.templates.find((f) => f.name === 'Demo::FixedArray')!
    expect(toPlantUml(templateGraph(index, family.id, 10))).toContain(': <<bind>> <U+003C>T1')
  })
})

describe('search', () => {
  const entries = buildSearch(model.types)
  const found = (q: string): string[] => search(entries, q).ids.map((i) => model.types[i]!.shortName)

  it('ranks exact, then prefix, then substring', () => {
    expect(found('button').slice(0, 2)).toEqual(['Button', 'RadioButton'])
    expect(found('holder')[0]).toMatch(/^Holder</)
    expect(found('s')[0]).toMatch(/^S/)
  })

  it('reports the total beyond the limit and ignores blank input', () => {
    expect(search(entries, 'demo', 3)).toMatchObject({ total: model.types.length - 1 })
    expect(search(entries, '  ').total).toBe(0)
  })
})

describe('utilities', () => {
  it('round-trips routes with awkward keys', () => {
    const key = 'A::B<C/D, 4>?#%'
    expect(parseRoute(formatRoute('namespace', key, { depth: 2, args: null }))).toEqual({ view: 'namespace', key, params: { depth: '2' } })
    expect(parseRoute('')).toMatchObject({ view: 'overview' })
    expect(parseRoute('#/type/%E0%A4%A')).toMatchObject({ view: 'type', key: '' })
  })

  it('truncates in the middle', () => {
    expect(truncate('abcdefghijklmnop', 10)).toHaveLength(10)
    expect(truncate('short', 10)).toBe('short')
  })

  it('tiles the treemap area', () => {
    const rects = treemap([6, 4, 3, 2, 1], { x: 0, y: 0, w: 100, h: 50 })
    expect(rects.reduce((sum, r) => sum + r.w * r.h, 0)).toBeCloseTo(5000)
    expect(rects.every((r) => r.x + r.w <= 100.001 && r.y + r.h <= 50.001)).toBe(true)
  })

  it('shows as many nodes as possible around the focus', () => {
    const at = (key: string, x: number, y: number) => ({ key, x, y, w: 10, h: 10 }) as Parameters<typeof bestWindow>[1]
    const focus = at('f', 0, 1000)
    const nodes = [focus, at('a', 0, 940), at('b', 40, 940), at('c', 80, 940), at('far', 5000, 1000)]
    const { x, y } = bestWindow(nodes, focus, 100, 100)
    const inside = nodes.filter((n) => n.x >= x && n.x + n.w <= x + 100 && n.y >= y && n.y + n.h <= y + 100)
    expect(inside.map((n) => n.key)).toEqual(['f', 'a', 'b', 'c'])
  })

  it('rejects fields the views would crash on', () => {
    const broken = (change: (m: any) => void): (() => unknown) => {
      const copy = structuredClone(model) as any
      change(copy)
      return () => validateModel(copy)
    }
    for (const change of [
      (m: any) => delete m.image.timestamp,
      (m: any) => (m.image = {}),
      (m: any) => (m.types[0].scope = [1, 2]),
      (m: any) => (m.types[0].bases = [null]),
      (m: any) => (m.types[0].vftables = [null]),
      (m: any) => (m.types[0].kind = 'x>>\n!include /etc/passwd\nclass Q <<y'),
    ]) {
      expect(broken(change)).toThrow(/Not a usable RTTI export/)
    }
  })

  it('accepts its own export and rejects broken ones', () => {
    expect(validateModel(JSON.parse(JSON.stringify(model))).types).toHaveLength(model.types.length)
    const broken = structuredClone(model)
    broken.types[3]!.bases[0]!.typeId = 999
    expect(() => validateModel(broken)).toThrow(/base outside/)
    expect(() => validateModel({ schema: 99 })).toThrow(/schema/)
  })
})
