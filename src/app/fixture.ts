// Hand-written synthetic model. None of it comes from a real binary.
import { SCHEMA_VERSION, type BaseRef, type RttiModel, type TemplateArg, type TypeInfo, type TypeKind, type Vftable } from '../core/model.ts'

const PURECALL = 0x401000

interface Spec {
  name: string
  scope?: string[]
  kind?: TypeKind
  bases?: (string | [string, Partial<BaseRef>])[]
  slots?: number[]
  extra?: [offset: number, forType: string, slots: number[]][]
  template?: [family: string, args: [TemplateArg['kind'], string, string[]?][]]
}

const fn = (n: number): number => 0x410000 + n * 16

const widgets = ['Button', 'CheckBox', 'ComboBox', 'Gauge', 'Grid', 'Icon', 'Label', 'ListBox', 'Menu', 'Slider', 'Spinner', 'Tooltip']

const SPECS: Spec[] = [
  { name: 'Object', scope: ['Demo'], slots: [fn(1), fn(2), PURECALL] },
  { name: 'IListener', scope: ['Demo'], kind: 'struct', slots: [PURECALL] },
  { name: 'IDrawable', scope: ['Demo', 'Gfx'], slots: [PURECALL, PURECALL] },
  { name: 'Node', scope: ['Demo'], bases: ['Demo::Object'], slots: [fn(3), fn(2), fn(4), fn(5)] },
  {
    name: 'Widget',
    scope: ['Demo', 'UI'],
    bases: ['Demo::Node', ['Demo::IListener', { mdisp: 8 }], ['Demo::Gfx::IDrawable', { mdisp: 12, nonPublic: true, attributes: 4 }]],
    slots: [fn(6), fn(2), fn(4), fn(5), fn(7)],
    extra: [[8, 'Demo::IListener', [fn(8)]], [12, 'Demo::Gfx::IDrawable', [fn(9), PURECALL]]],
  },
  ...widgets.map((name, i): Spec => ({ name, scope: ['Demo', 'UI'], bases: ['Demo::UI::Widget'], slots: [fn(20 + i), fn(2), fn(4), fn(5), fn(7)] })),
  { name: 'RadioButton', scope: ['Demo', 'UI'], bases: ['Demo::UI::Button'], slots: [fn(40), fn(2), fn(4), fn(5), fn(7)] },
  { name: 'Stream', scope: ['Demo', 'IO'], bases: [['Demo::Object', { virtual: true, pdisp: 0, vdisp: 4, attributes: 0x10 }]], slots: [fn(50), fn(2), fn(51)] },
  { name: 'Color', scope: ['Demo', 'Gfx'], kind: 'enum' },
  { name: 'Point', scope: [], kind: 'struct' },
  {
    name: 'Holder<Demo::UI::Button>',
    scope: ['Demo'],
    bases: ['Demo::Object'],
    slots: [fn(60), fn(2), fn(61)],
    template: ['Demo::Holder', [['type', 'Demo::UI::Button', ['Demo::UI::Button']]]],
  },
  {
    name: 'Holder<Demo::IO::Stream>',
    scope: ['Demo'],
    bases: ['Demo::Object'],
    slots: [fn(62), fn(2), fn(63)],
    template: ['Demo::Holder', [['type', 'Demo::IO::Stream', ['Demo::IO::Stream']]]],
  },
  {
    name: 'FixedArray<int,16>',
    scope: ['Demo'],
    template: ['Demo::FixedArray', [['type', 'int'], ['value', '16']]],
  },
]

export function fixtureModel(): RttiModel {
  const full = (s: Spec): string => [...(s.scope ?? []), s.name].join('::')
  const ids = new Map(SPECS.map((s, i) => [full(s), i]))
  const id = (name: string): number => ids.get(name)!
  const families = [...new Set(SPECS.flatMap((s) => (s.template ? [s.template[0]] : [])))]
  const table = (i: number, offset: number, forTypeId: number, slots: number[]): Vftable => ({
    va: 0x900000 + i * 64 + offset,
    colVa: 0xa00000 + i * 64 + offset,
    offset,
    forTypeId,
    slots,
  })

  const types = SPECS.map((s, i): TypeInfo => {
    const bases = (s.bases ?? []).map((b): BaseRef => {
      const [name, patch] = typeof b === 'string' ? [b, {}] : b
      return { typeId: id(name), mdisp: 0, pdisp: -1, vdisp: 0, attributes: 0, virtual: false, nonPublic: false, ...patch }
    })
    return {
      id: i,
      mangled: `.?AVfixture${i}@@`,
      name: full(s),
      kind: s.kind ?? 'class',
      scope: s.scope ?? [],
      shortName: s.name,
      typeDescriptorVa: 0xb00000 + i * 32,
      bases,
      vftables: s.slots
        ? [table(i, 0, i, s.slots), ...(s.extra ?? []).map(([offset, forType, slots]) => table(i, offset, id(forType), slots))]
        : [],
      multipleInheritance: bases.length > 1,
      virtualInheritance: bases.some((b) => b.virtual),
      ambiguous: false,
      hasHierarchy: s.kind !== 'enum',
      template: s.template
        ? {
            familyId: families.indexOf(s.template[0]),
            args: s.template[1].map(([kind, text, refs]) => ({ kind, text, refs: (refs ?? []).map(id) })),
          }
        : null,
    }
  })

  return {
    schema: SCHEMA_VERSION,
    image: {
      fileName: 'synthetic-fixture.exe',
      size: 1048576,
      sha256: '0'.repeat(64),
      imageBase: 0x400000,
      timestamp: 1000000000,
      vftableCount: types.reduce((n, t) => n + t.vftables.length, 0),
      completeObjectLocatorCount: types.reduce((n, t) => n + t.vftables.length, 0),
      purecallVa: PURECALL,
    },
    types,
    templates: families.map((name, familyId) => {
      const instances = types.filter((t) => t.template?.familyId === familyId)
      return {
        id: familyId,
        name,
        arity: Math.max(...instances.map((t) => t.template!.args.length)),
        instanceIds: instances.map((t) => t.id),
      }
    }),
  }
}
