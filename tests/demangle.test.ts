import { describe, expect, it } from 'vitest'
import { demangleTypeName } from '../src/core/demangle.ts'

const name = (mangled: string) => demangleTypeName(mangled).name
/** Renders the arguments of a one-off template A */
const args = (encoded: string) => demangleTypeName(`.?AV?$A@${encoded}@@`).template!.args
const texts = (encoded: string) => args(encoded).map((a) => a.text)

describe('plain names', () => {
  it('reads kind, scope and short name', () => {
    expect(demangleTypeName('.?AVLeaf@Inner@Outer@@')).toEqual({
      kind: 'class',
      name: 'Outer::Inner::Leaf',
      scope: ['Outer', 'Inner'],
      shortName: 'Leaf',
      template: null,
    })
    expect(demangleTypeName('.?AUS@@').kind).toBe('struct')
    expect(demangleTypeName('.?ATU@@').kind).toBe('union')
    expect(demangleTypeName('.?AW4E@@').kind).toBe('enum')
  })

  it('keeps anonymous namespaces distinct and back-referencable', () => {
    expect(name('.?AVF@?A0x1234abcd@@')).toBe('(anonymous 1234abcd)::F')
    expect(texts('VF@?A0x0000ffff@@VG@2@')).toEqual(['(anonymous 0000ffff)::F', '(anonymous 0000ffff)::G'])
  })

  it('names local classes after their function', () => {
    expect(name('.?AVL@?1??run@C@N@@QAEXPAVArg@3@@Z@')).toBe('N::C::run(N::Arg*)::L')
    expect(name('.?AVL@?1??run@C@@QBEXXZ@')).toBe('C::run() const::L')
    expect(name('.?AVL@?2??f@C@@SAXXZ@')).toBe('C::f()#3::L')
    expect(name('.?AVL@?1???0C@@QAE@H@Z@')).toBe('C::C(int)::L')
  })
})

describe('templates', () => {
  it('describes the innermost instantiation', () => {
    const t = demangleTypeName('.?AV?$Box@VItem@N@@H@N@@')
    expect(t.name).toBe('N::Box<N::Item, int>')
    expect(t.shortName).toBe('Box<N::Item, int>')
    expect(t.template).toEqual({
      base: 'N::Box',
      args: [
        { kind: 'type', text: 'N::Item', mentions: ['N::Item'] },
        { kind: 'type', text: 'int', mentions: [] },
      ],
    })
  })

  it('leaves template null when only a scope is templated', () => {
    const t = demangleTypeName('.?AVNode@?$List@H@std@@')
    expect(t.name).toBe('std::List<int>::Node')
    expect(t.template).toBeNull()
  })

  it('collects mentions at any depth, including template scopes', () => {
    expect(args('V?$B@PAV?$C@UD@@@@@@')[0]!.mentions.sort()).toEqual(['B<C<D>*>', 'C<D>', 'D'])
    expect(args('VNode@?$List@VT@@@@')[0]!.mentions.sort()).toEqual(['List<T>', 'List<T>::Node', 'T'])
  })

  it('scopes name back-references to the argument list', () => {
    // inside B: 0=B 1=X; outside: 0=A 1=B<X> 2=N
    expect(name('.?AV?$A@V?$B@VX@@V1@@@V1@@N@@')).toBe('N::A<B<X, X>, B<X, X>>')
    const repeated = args('V?$B@VX@@@@V1@')[1]!
    expect(repeated.text).toBe('B<X>')
    expect(repeated.mentions.sort()).toEqual(['B<X>', 'X'])
    expect(() => name('.?AV?$A@VX@@V?$B@V1@@@@@')).toThrow()
  })

  it('back-references function parameter types', () => {
    expect(texts('P6AXPAVB@@0@Z')).toEqual(['void (*)(B*, B*)'])
    expect(args('P6AXPAVB@@0@Z')[0]!.mentions).toEqual(['B'])
  })

  it('skips empty packs', () => {
    expect(texts('$$V')).toEqual([])
    expect(texts('H$$$VH')).toEqual(['int', 'int'])
    expect(texts('$S')).toEqual([])
  })
})

describe('non-type arguments', () => {
  it('decodes integers', () => {
    expect(texts('$00$09$0A@$0BA@$0?0$0PPPPPPPPPPPPPPPP@')).toEqual([
      '1', '10', '0', '16', '-1', '18446744073709551615',
    ])
    expect(args('$00')[0]!.kind).toBe('value')
  })

  it('reads addresses of data and functions', () => {
    expect(args('$1?key@Cls@N@@2PADA')).toEqual([{ kind: 'symbol', text: '&N::Cls::key', mentions: ['N::Cls'] }])
    expect(texts('$1?f@@YAXH@Z$1?g@C@@QAEHPAVD@@@ZH')).toEqual(['&f(int)', '&C::g(D*)', 'int'])
    expect(texts('$1??_7C@@6B@$1?v@@3PAUS@@AH')).toEqual(["&C::`vftable'", '&v', 'int'])
  })
})

describe('compound types', () => {
  it('renders primitives, pointers, references and qualifiers', () => {
    expect(texts('_N_W_J_K')).toEqual(['bool', 'wchar_t', '__int64', 'unsigned __int64'])
    expect(texts('PADQAHPBDPCHPDH')).toEqual([
      'char*', 'int* const', 'char const*', 'int volatile*', 'int const volatile*',
    ])
    expect(texts('AAHABQAVB@@$$CBH$$QAH')).toEqual(['int&', 'B* const&', 'int const', 'int&&'])
  })

  it('renders arrays', () => {
    expect(texts('$$BY03HPAY112DPAY03P6AXXZ')).toEqual(['int[4]', 'char (*)[2][3]', 'void (* (*)[4])()'])
  })

  it('renders function types and pointers', () => {
    expect(texts('P6AXH@ZP6GHHZZ$$A6AXXZPAP6AXXZ')).toEqual([
      'void (*)(int)', 'int (__stdcall *)(int, ...)', 'void()', 'void (**)()',
    ])
    expect(texts('P6AP6AHH@ZXZ')).toEqual(['int (* (*)())(int)'])
  })

  it('renders member pointers', () => {
    expect(texts('P8C@@BEXPAVD@@@ZPQC@@H')).toEqual(['void (C::*)(D*) const', 'int C::*'])
    expect(args('P8C@@AEXXZ')[0]!.mentions).toEqual(['C'])
  })
})

describe('bad input', () => {
  it('throws on anything it cannot read', () => {
    for (const bad of ['', 'Foo', '.?AVFoo', '.?AVFoo@@junk', '.?AXFoo@@', '.?AV?$A@9@@']) {
      expect(() => name(bad), bad).toThrow()
    }
  })

  it('renders what survives of a name MSVC truncated to an MD5 suffix', () => {
    const hash = '0123456789abcdef0123456789abcdef'
    const t = demangleTypeName(`.?AU?$A@U?$B@VC@N@@VLongNam${hash}`)
    expect(t.name).toBe(`A<B<N::C, LongNam......>...> (truncated ${hash})`)
    expect(t.template!.base).toBe('A')
    expect(t.template!.args[0]!.mentions).toEqual(['N::C'])
  })
})

describe('hostile input', () => {
  it('gives up when back-references expand a short name without bound', () => {
    const nest = (n: number): string => (n === 0 ? 'PAH' : `P6AX${nest(n - 1)}${String(n - 1).repeat(3)}@Z`)
    expect(() => demangleTypeName(`.?AV?$F@${nest(9)}@@`)).toThrow(/expands past/)
    expect(demangleTypeName(`.?AV?$F@${nest(3)}@@`).name.length).toBeGreaterThan(100)
  })
})
