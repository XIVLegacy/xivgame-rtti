// Just enough of a 32-bit x86 length decoder to tell where an absolute address operand sits.

export interface Instruction {
  length: number
  /**
   * Offsets, from the start, of 4 byte fields that name an object: a memory
   * displacement other than a call target, or a mov or push immediate; -1 if none
   */
  disp: number
  imm: number
}

// Per opcode: m = ModRM, b = imm8, w = imm16, z = imm16/32, r = relative, o = moffs
const ONE: string[] = new Array(256).fill('')
const TWO: string[] = new Array(256).fill('m')

const set = (table: string[], codes: (number | [number, number])[], shape: string): void => {
  for (const code of codes) {
    const [from, to] = typeof code === 'number' ? [code, code] : code
    for (let i = from; i <= to; i++) table[i] = shape
  }
}

for (let row = 0; row < 0x40; row += 8) {
  set(ONE, [[row, row + 3]], 'm')
  ONE[row + 4] = 'b'
  ONE[row + 5] = 'z'
}
set(ONE, [0x62, 0x63, [0x84, 0x8f], 0xc4, 0xc5, [0xd0, 0xd3], [0xd8, 0xdf], 0xf6, 0xf7, 0xfe, 0xff], 'm')
set(ONE, [0x69, 0x81, 0xc7], 'mz')
set(ONE, [0x6b, 0x80, 0x82, 0x83, 0xc0, 0xc1, 0xc6], 'mb')
set(ONE, [0x6a, [0x70, 0x7f], 0xa8, [0xb0, 0xb7], 0xcd, 0xd4, 0xd5, [0xe0, 0xe7], 0xeb], 'b')
set(ONE, [0x68, 0xa9, [0xb8, 0xbf]], 'z')
set(ONE, [0xe8, 0xe9], 'r')
set(ONE, [[0xa0, 0xa3]], 'o')
set(ONE, [0xc2, 0xca], 'w')
ONE[0xc8] = 'wb'
set(ONE, [0x9a, 0xea], 'zw')

set(TWO, [[0x05, 0x09], 0x0b, [0x30, 0x37], 0x77, [0xa0, 0xa2], [0xa8, 0xaa], [0xc8, 0xcf]], '')
set(TWO, [[0x70, 0x73], 0xa4, 0xac, 0xba, 0xc2, [0xc4, 0xc6], 0x0f], 'mb')
set(TWO, [[0x80, 0x8f]], 'r')

const PREFIXES = new Set([0x26, 0x2e, 0x36, 0x3e, 0x64, 0x65, 0x66, 0x67, 0xf0, 0xf2, 0xf3])

export function decode(b: Uint8Array, at: number): Instruction {
  let i = at
  let wide = 4
  let address16 = false
  while (PREFIXES.has(b[i]!) && i - at < 4) {
    if (b[i] === 0x66) wide = 2
    if (b[i] === 0x67) address16 = true
    i++
  }
  const op = b[i++]!
  let shape = ONE[op]!
  if (op === 0x0f) {
    const second = b[i++]!
    shape = TWO[second]!
    if (second === 0x38 || second === 0x3a) {
      i++
      shape = second === 0x3a ? 'mb' : 'm'
    }
  }
  let disp = -1
  let imm = -1
  let indirect = false
  for (const part of shape) {
    if (part === 'm') {
      const modrm = b[i++]!
      const mod = modrm >> 6
      const rm = modrm & 7
      // CALL and JMP through memory: devirtualized calls read vftable slots this way
      if (op === 0xff) indirect = (modrm & 0x38) === 0x10 || (modrm & 0x38) === 0x20
      // TEST is the only member of the F6/F7 group with an immediate
      if ((op === 0xf6 || op === 0xf7) && (modrm & 0x38) <= 0x08) i += op === 0xf6 ? 1 : wide
      if (mod === 3) continue
      if (address16) {
        i += mod === 1 ? 1 : mod === 2 || rm === 6 ? 2 : 0
        continue
      }
      let base = rm
      if (rm === 4) base = b[i++]! & 7
      if (mod === 2 || (mod === 0 && base === 5)) {
        disp = i - at
        i += 4
      } else if (mod === 1) i += 1
    } else if (part === 'b') i += 1
    else if (part === 'w') i += 2
    else if (part === 'r') i += wide
    else if (part === 'o') {
      disp = i - at
      i += address16 ? 2 : 4
    } else {
      if (wide === 4) imm = i - at
      i += wide
    }
  }
  if (indirect) disp = -1
  // Immediates of arithmetic and logic are masks and counts, not addresses
  if (!((op >= 0xb8 && op <= 0xbf) || op === 0x68 || op === 0xc7)) imm = -1
  return { length: i - at, disp, imm }
}

type IsCode = (address: number) => boolean

const dword = (b: Uint8Array, i: number): number => (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16) | (b[i + 3]! << 24)) >>> 0

/**
 * True when linear decoding from `start` puts an address operand at `at`. Switch
 * jump tables sit inside functions and are stepped over, not decoded.
 */
function operandAt(b: Uint8Array, start: number, at: number, isCode: IsCode): boolean {
  let i = start
  for (;;) {
    if (i % 4 === 0 && i + 8 <= at && isCode(dword(b, i)) && isCode(dword(b, i + 4))) {
      do i += 4
      while (i + 4 <= at && isCode(dword(b, i)))
    }
    const next = decode(b, i)
    if (i + next.length > at) return (next.disp >= 0 && i + next.disp === at) || (next.imm >= 0 && i + next.imm === at)
    i += next.length
  }
}

/**
 * True when the dword at `at` is an address operand of an instruction. Decoding
 * starts after the int3 padding that precedes the enclosing function. Where none
 * is near, the majority reading from many earlier offsets stands in.
 */
export function isAddressOperand(b: Uint8Array, at: number, floor: number, isCode: IsCode): boolean {
  for (let start = at - 1; start >= Math.max(floor + 2, at - 65536); start--) {
    if (b[start - 1] === 0xcc && b[start - 2] === 0xcc && b[start] !== 0xcc) return operandAt(b, start, at, isCode)
  }
  let yes = 0
  let no = 0
  for (let start = Math.max(floor, at - 48); start < at; start++) {
    if (operandAt(b, start, at, isCode)) yes++
    else no++
  }
  return yes > no
}
