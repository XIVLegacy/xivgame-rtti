// Demangler for MSVC RTTI TypeDescriptor names such as .?AV?$Foo@H@Bar@@

export interface DemangledArg {
  kind: 'type' | 'value' | 'symbol' | 'other'
  text: string
  /** Names (as DemangledType.name) of every class/struct/union/enum inside the argument */
  mentions: string[]
}

export interface DemangledType {
  kind: 'class' | 'struct' | 'union' | 'enum'
  name: string
  scope: string[]
  shortName: string
  /** Describes the innermost name only. base is the qualified name without its argument list */
  template: null | { base: string; args: DemangledArg[] }
}

interface Template {
  base: string
  args: DemangledArg[]
}

/** One name fragment. This is also what the name back-reference table stores */
interface Piece {
  text: string
  mentions: string[]
  template?: Template
  /** Set for a function acting as the scope of a local entity */
  expanded?: string[]
}

/** A type split around the point where a declarator name would go */
interface Type {
  pre: string
  post: string
  /** Pointers to these need parentheses */
  wrap: boolean
}

/** Input ended inside a truncated name. text is what could still be rendered */
class Cut extends Error {
  text: string
  template?: Template
  constructor(text: string) {
    super('truncated name')
    this.text = text
  }
}

const PRIMITIVES: Record<string, string> = {
  C: 'signed char', D: 'char', E: 'unsigned char', F: 'short', G: 'unsigned short', H: 'int',
  I: 'unsigned int', J: 'long', K: 'unsigned long', M: 'float', N: 'double', O: 'long double',
  X: 'void', Z: '...',
}

const EXTENDED: Record<string, string> = {
  D: '__int8', E: 'unsigned __int8', F: '__int16', G: 'unsigned __int16', H: '__int32',
  I: 'unsigned __int32', J: '__int64', K: 'unsigned __int64', L: '__int128',
  M: 'unsigned __int128', N: 'bool', Q: 'char8_t', S: 'char16_t', U: 'char32_t', W: 'wchar_t',
}

// Calling conventions come in pairs (plain, exported)
const CONVENTIONS: Record<string, string> = {
  A: '__cdecl', B: '__cdecl', C: '__pascal', D: '__pascal', E: '__thiscall', F: '__thiscall',
  G: '__stdcall', H: '__stdcall', I: '__fastcall', J: '__fastcall', M: '__clrcall', Q: '__vectorcall',
}

/** Back-references can grow a short name exponentially. Far above any real one */
const MAX_TEXT = 1 << 16

const CV = ['', ' const', ' volatile', ' const volatile']

const OPERATORS: Record<string, string> = {
  '2': 'operator new', '3': 'operator delete', '4': 'operator=', '5': 'operator>>',
  '6': 'operator<<', '7': 'operator!', '8': 'operator==', '9': 'operator!=', A: 'operator[]',
  C: 'operator->', D: 'operator*', E: 'operator++', F: 'operator--', G: 'operator-',
  H: 'operator+', I: 'operator&', J: 'operator->*', K: 'operator/', L: 'operator%',
  M: 'operator<', N: 'operator<=', O: 'operator>', P: 'operator>=', Q: 'operator,',
  R: 'operator()', S: 'operator~', T: 'operator^', U: 'operator|', V: 'operator&&',
  W: 'operator||', X: 'operator*=', Y: 'operator+=', Z: 'operator-=', _0: 'operator/=',
  _1: 'operator%=', _2: 'operator>>=', _3: 'operator<<=', _4: 'operator&=', _5: 'operator|=',
  _6: 'operator^=', _7: '`vftable\'', _8: '`vbtable\'', _E: '`vector deleting destructor\'',
  _G: '`scalar deleting destructor\'', _U: 'operator new[]', _V: 'operator delete[]',
}

const unique = (list: string[]) => [...new Set(list)]
const show = (t: Type) => t.pre + t.post
const simple = (pre: string): Type => ({ pre, post: '', wrap: false })
// A qualifier can be encoded twice (B on the reference and Q on the pointer)
const qualify = (t: Type, cv: string): Type => (t.pre.endsWith(cv) ? t : { ...t, pre: t.pre + cv })

class Parser {
  private s: string
  private i = 0
  private lenient: boolean
  private names: Piece[] = []
  private params: { type: Type; mentions: string[] }[] = []
  /** Every class name seen so far, in order. Slices give per-argument mentions */
  private log: string[] = []

  constructor(s: string, lenient: boolean) {
    this.s = s
    this.lenient = lenient
  }

  private fail(what: string): never {
    if (this.lenient && this.i >= this.s.length) throw new Cut('...')
    throw new Error(`cannot demangle: ${what} at offset ${this.i} of ${this.s}`)
  }

  /** Adds up the text built so far and gives up past the cap */
  private grow(total: number, more: string): number {
    total += more.length
    if (total > MAX_TEXT) throw new Error(`cannot demangle: name expands past ${MAX_TEXT} characters`)
    return total
  }

  private peek(ahead = 0): string {
    return this.s[this.i + ahead] ?? ''
  }

  private take(): string {
    if (this.i >= this.s.length) this.fail('unexpected end')
    return this.s[this.i++]!
  }

  private eat(prefix: string): boolean {
    if (!this.s.startsWith(prefix, this.i)) return false
    this.i += prefix.length
    return true
  }

  private expect(prefix: string): void {
    if (!this.eat(prefix)) this.fail(`expected '${prefix}'`)
  }

  private ident(): string {
    const end = this.s.indexOf('@', this.i)
    if (end < 0) {
      const rest = this.s.slice(this.i)
      this.i = this.s.length
      if (this.lenient) throw new Cut(rest + '...')
      this.fail('unterminated identifier')
    }
    if (end === this.i) this.fail('empty identifier')
    const out = this.s.slice(this.i, end)
    this.i = end + 1
    return out
  }

  private number(): bigint {
    const sign = this.eat('?') ? -1n : 1n
    const c = this.take()
    if (c >= '0' && c <= '9') return sign * BigInt(Number(c) + 1)
    let value = 0n
    for (let d = c; d !== '@'; d = this.take()) {
      if (d < 'A' || d > 'P') this.fail('bad number')
      value = value * 16n + BigInt(d.charCodeAt(0) - 65)
    }
    return sign * value
  }

  private memorize(key: Piece): void {
    if (this.names.length < 10 && !this.names.some((n) => n.text === key.text)) this.names.push(key)
  }

  private backref(): Piece {
    const piece = this.names[Number(this.take())]
    if (!piece) this.fail('bad name back-reference')
    this.log.push(...piece.mentions)
    return piece
  }

  /** Parses after "?$". Template argument lists have their own back-reference tables */
  private templateName(memorize: boolean): Piece {
    const outerNames = this.names
    const outerParams = this.params
    this.names = []
    this.params = []
    const start = this.log.length
    try {
      const base = this.peek() === '?' ? this.specialName() : this.simpleName().text
      const args = this.templateArgs(base)
      const piece: Piece = {
        text: `${base}<${args.map((a) => a.text).join(', ')}>`,
        mentions: unique(this.log.slice(start)),
        template: { base, args },
      }
      this.names = outerNames
      if (memorize) this.memorize(piece)
      return piece
    } finally {
      this.names = outerNames
      this.params = outerParams
    }
  }

  private simpleName(): Piece {
    const piece: Piece = { text: this.ident(), mentions: [] }
    this.memorize(piece)
    return piece
  }

  /** The innermost name of a qualified name */
  private unqualified(isSymbol: boolean): Piece {
    if (this.peek() >= '0' && this.peek() <= '9') return this.backref()
    if (this.eat('?$')) return this.templateName(!isSymbol)
    if (isSymbol && this.peek() === '?') return { text: this.specialName(), mentions: [] }
    return this.simpleName()
  }

  /** Operator and constructor names. "?0" and "?1" are resolved by the caller */
  private specialName(): string {
    this.expect('?')
    let code = this.take()
    if (code === '0' || code === '1') return `?${code}`
    if (code === 'B') return 'operator cast'
    if (code === '_') code += this.take()
    return OPERATORS[code] ?? this.fail('unknown operator')
  }

  private scopePiece(): Piece {
    if (this.peek() >= '0' && this.peek() <= '9') return this.backref()
    if (this.eat('?$')) return this.templateName(true)
    if (this.eat('?A')) {
      const key = this.s[this.i] === '@' ? (this.i++, '') : this.ident()
      const piece = { text: key ? `(anonymous ${key.replace(/^0x/, '')})` : '(anonymous)', mentions: [] }
      this.memorize(piece)
      return piece
    }
    if (this.eat('?')) return this.localScope()
    return this.simpleName()
  }

  /** ?<block number>?<function symbol> */
  private localScope(): Piece {
    const block = this.number()
    this.expect('?')
    const start = this.log.length
    const symbol = this.symbol()
    const parts = [...symbol.parts]
    // 2 is the outermost block of a function body and is left implicit
    parts[parts.length - 1] += block === 2n ? '' : `#${block}`
    return { text: parts.join('::'), mentions: unique(this.log.slice(start)), expanded: parts }
  }

  /** Reads enclosing scopes up to '@' and returns all parts, outermost first */
  private qualified(first: Piece): string[] {
    const pieces = [first]
    try {
      while (!this.eat('@')) pieces.unshift(this.scopePiece())
    } catch (e) {
      if (!(e instanceof Cut)) throw e
      throw new Cut(`...::${first.text}`)
    }
    const parts: string[] = []
    let size = 0
    pieces.forEach((p, n) => {
      for (const part of p.expanded ?? [p.text]) {
        size = this.grow(size, part)
        parts.push(part)
      }
      // A scope that is a template instantiation can only be a class
      if (p.template && n < pieces.length - 1) this.log.push(parts.join('::'))
    })
    return parts
  }

  private className(): string[] {
    const parts = this.qualified(this.unqualified(false))
    this.log.push(parts.join('::'))
    return parts
  }

  private tag(c: string): DemangledType['kind'] {
    if (c === 'T') return 'union'
    if (c === 'U') return 'struct'
    if (c === 'V') return 'class'
    if (c !== 'W') this.fail('unknown type tag')
    const underlying = this.take()
    if (underlying < '0' || underlying > '7') this.fail('bad enum')
    return 'enum'
  }

  private templateArgs(base: string): DemangledArg[] {
    const args: DemangledArg[] = []
    let start = this.log.length
    let size = 0
    const add = (kind: DemangledArg['kind'], text: string) => {
      size = this.grow(size, text)
      args.push({ kind, text, mentions: unique(this.log.slice(start)) })
    }
    try {
      while (!this.eat('@')) {
        start = this.log.length
        if (this.eat('$$$V') || this.eat('$$V') || this.eat('$$Z') || this.eat('$S')) continue
        if (this.eat('$0')) add('value', String(this.number()))
        else if (this.eat('$1')) add('symbol', `&${this.symbolText()}`)
        else if (this.eat('$E')) add('symbol', this.symbolText())
        else if (this.eat('$2')) add('other', `${this.number()}e${this.number()}`)
        else if (this.eat('$H')) add('other', this.memberConstant(1))
        else if (this.eat('$I')) add('other', this.memberConstant(2))
        else if (this.eat('$J')) add('other', this.memberConstant(3))
        else if (this.eat('$F')) add('other', this.tuple([], 2))
        else if (this.eat('$G')) add('other', this.tuple([], 3))
        else if (this.eat('$D')) add('other', `\`template-parameter${this.number()}'`)
        else if (this.eat('$$Y')) add('type', this.className().join('::'))
        else add('type', show(this.type()))
      }
    } catch (e) {
      if (!(e instanceof Cut)) throw e
      add('type', e.text)
      const cut = new Cut(`${base}<${args.map((a) => a.text).join(', ')}...>`)
      cut.template = { base, args }
      throw cut
    }
    return args
  }

  private memberConstant(offsets: number): string {
    return this.tuple(this.peek() === '?' ? [this.symbolText()] : [], offsets)
  }

  private tuple(head: string[], count: number): string {
    for (let n = 0; n < count; n++) head.push(String(this.number()))
    return `{${head.join(', ')}}`
  }

  private symbolText(): string {
    return this.symbol().parts.join('::')
  }

  /** A full "?name@scope@@<encoding>" symbol. Functions keep their parameter list */
  private symbol(): { parts: string[] } {
    this.expect('?')
    const first = this.unqualified(true)
    const parts = this.qualified(first)
    const last = parts.length - 1
    if (first.text === '?0' || first.text === '?1') {
      const owner = parts[last - 1] ?? this.fail('constructor without class')
      parts[last] = (first.text === '?1' ? '~' : '') + owner.replace(/<.*/, '')
    }
    const owner = parts.slice(0, -1).join('::')
    const c = this.peek()
    if (c >= '0' && c <= '9') {
      this.i++
      // 0..2 are static members, so the enclosing scope is a class
      if (c <= '2') this.log.push(owner)
      if (c <= '4') this.variableType()
      else if (c === '6' || c === '7') this.vftableQualifiers()
      else if (c !== '8' && c !== '9') this.fail('unknown symbol class')
    } else {
      const signature = this.functionEncoding(owner)
      parts[last] += signature
    }
    return { parts }
  }

  private variableType(): void {
    const pointer = /^([ABPQRS]|\$\$Q)/.test(this.s.slice(this.i, this.i + 3))
    const member = pointer && /^[PQRS][EFI]*([Q-T]|8)/.test(this.s.slice(this.i, this.i + 8))
    this.type()
    if (pointer) this.extQualifiers()
    const q = this.take()
    if (!/[A-DQ-T]/.test(q)) this.fail('bad storage qualifier')
    if (member) this.className()
  }

  private vftableQualifiers(): void {
    this.extQualifiers()
    this.take()
    while (!this.eat('@')) this.className()
  }

  private functionEncoding(owner: string): string {
    this.eat('$$J0')
    const access = this.take()
    if (access === '9') return ''
    if (access === 'Y' || access === 'Z') return this.functionType('', false).post
    if (access < 'A' || access > 'X') this.fail('unsupported function class')
    // Groups of eight per access level: plain, static, virtual, adjustor thunk
    const group = (access.charCodeAt(0) - 65) % 8
    this.log.push(owner)
    if (group >= 6) this.number()
    const isStatic = group === 2 || group === 3
    return this.functionType('', !isStatic).post
  }

  private extQualifiers(): void {
    while (this.eat('E') || this.eat('F') || this.eat('I'));
  }

  private cv(): string {
    const at = 'ABCD'.indexOf(this.take())
    return at < 0 ? this.fail('bad qualifier') : CV[at]!
  }

  /** Parses "<convention><return><params><throw>", with this-qualifiers first for members */
  private functionType(declarator: string, hasThis: boolean): Type {
    let quals = ''
    if (hasThis) {
      this.extQualifiers()
      const ref = this.eat('G') ? ' &' : this.eat('H') ? ' &&' : ''
      quals = this.cv() + ref
    }
    const convention = CONVENTIONS[this.take()] ?? this.fail('unknown calling convention')
    let result: Type | null = null
    if (!this.eat('@')) {
      const cv = this.eat('?') ? this.cv() : ''
      result = qualify(this.type(), cv)
    }
    const params = this.parameters()
    if (!this.eat('Z') && !this.eat('_E')) this.fail('missing throw specification')

    // The default convention is omitted
    const shown = convention === (hasThis ? '__thiscall' : '__cdecl') ? '' : convention
    const inner = [shown, declarator].filter(Boolean).join(' ')
    const tail = `(${params.join(', ')})${quals}`
    if (!declarator) {
      return { pre: [result ? show(result) : '', shown].filter(Boolean).join(' '), post: tail, wrap: true }
    }
    const ret = result ?? simple('')
    return { pre: `${ret.pre} (${inner}`, post: `)${tail}${ret.post}`, wrap: false }
  }

  private parameters(): string[] {
    if (this.eat('X')) return []
    const out: string[] = []
    let size = 0
    for (;;) {
      if (this.eat('@')) return out
      if (this.eat('Z')) return [...out, '...']
      if (this.peek() >= '0' && this.peek() <= '9') {
        const found = this.params[Number(this.take())]
        if (!found) this.fail('bad parameter back-reference')
        this.log.push(...found.mentions)
        const text = show(found.type)
        size = this.grow(size, text)
        out.push(text)
        continue
      }
      const from = this.i
      const start = this.log.length
      const type = this.type()
      // Single character encodings are never back-referenced
      if (this.i - from > 1 && this.params.length < 10) {
        this.params.push({ type, mentions: unique(this.log.slice(start)) })
      }
      const text = show(type)
      size = this.grow(size, text)
      out.push(text)
    }
  }

  private type(): Type {
    if (this.eat('$$T')) return simple('std::nullptr_t')
    if (this.eat('$$Q')) return this.pointer('&&', '')
    if (this.eat('$$C')) {
      const cv = this.cv()
      return qualify(this.type(), cv)
    }
    if (this.eat('$$B')) return this.type()
    if (this.eat('$$A6')) return this.functionType('', false)
    if (this.eat('$$A8@@')) return this.functionType('', true)
    if (this.eat('?')) {
      const cv = this.cv()
      return qualify(this.type(), cv)
    }
    const c = this.take()
    if (PRIMITIVES[c]) return simple(PRIMITIVES[c])
    switch (c) {
      case '_': {
        const extended = EXTENDED[this.take()]
        return simple(extended ?? this.fail('unknown extended type'))
      }
      case 'T':
      case 'U':
      case 'V':
      case 'W':
        this.tag(c)
        return simple(this.className().join('::'))
      case 'P':
        return this.pointer('*', '')
      case 'Q':
        return this.pointer('*', ' const')
      case 'R':
        return this.pointer('*', ' volatile')
      case 'S':
        return this.pointer('*', ' const volatile')
      case 'A':
        return this.pointer('&', '')
      case 'B':
        return this.pointer('&', ' volatile')
      case 'Y': {
        const rank = Number(this.number())
        let dims = ''
        for (let n = 0; n < rank; n++) dims += `[${this.number()}]`
        const element = this.type()
        return { pre: element.pre, post: dims + element.post, wrap: true }
      }
      default:
        this.i--
        return this.fail('unknown type')
    }
  }

  private pointer(symbol: string, own: string): Type {
    if (this.eat('6')) return this.functionType(symbol + own, false)
    this.extQualifiers()
    if (this.eat('8')) {
      const cls = this.className().join('::')
      return this.functionType(`${cls}::${symbol}${own}`, true)
    }
    const q = this.take()
    let at = 'ABCD'.indexOf(q)
    let declarator = symbol
    if (at < 0) {
      at = 'QRST'.indexOf(q)
      if (at < 0) this.fail('bad pointee qualifier')
      declarator = ` ${this.className().join('::')}::${symbol}`
    }
    const target = qualify(this.type(), CV[at]!)
    if (target.wrap) {
      return { pre: `${target.pre} (${declarator.trim()}${own}`, post: `)${target.post}`, wrap: false }
    }
    return { pre: target.pre + declarator + own, post: target.post, wrap: false }
  }

  top(): DemangledType {
    this.expect('.?A')
    const kind = this.tag(this.take())
    let parts: string[]
    let template: Template | null = null
    try {
      const first = this.unqualified(false)
      parts = this.qualified(first)
      if (first.template) {
        const base = [...parts.slice(0, -1), first.template.base].join('::')
        template = { base, args: first.template.args }
      }
    } catch (e) {
      // The enclosing scopes of a truncated name are lost
      if (!(e instanceof Cut)) throw e
      parts = [e.text]
      template = e.template ?? null
      this.i = this.s.length
    }
    if (this.i !== this.s.length) this.fail('trailing characters')
    return {
      kind,
      name: parts.join('::'),
      scope: parts.slice(0, -1),
      shortName: parts[parts.length - 1]!,
      template,
    }
  }
}

export function demangleTypeName(mangled: string): DemangledType {
  // MSVC caps over-long names by replacing the tail with an MD5 of the full name
  const hash = mangled.endsWith('@') ? null : /[0-9a-f]{32}$/.exec(mangled)
  if (!hash) return new Parser(mangled, false).top()
  const out = new Parser(mangled.slice(0, hash.index), true).top()
  const tag = ` (truncated ${hash[0]})`
  return { ...out, name: out.name + tag, shortName: out.shortName + tag }
}
