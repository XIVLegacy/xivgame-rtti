import type { TypeInfo } from '../../core/model.ts'

/** Middle truncation: the head names the template, the tail tells siblings apart. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  const head = Math.ceil((max - 3) * 0.65)
  return `${text.slice(0, head)}...${text.slice(text.length - (max - 3 - head))}`
}

/** A short name as drawn in a box: unqualified, with the hash of a cut name abbreviated. */
export const boxName = (shortName: string): string =>
  unqualify(shortName).replace(/ \(truncated [0-9a-f]{26}([0-9a-f]{6})\)$/, ' (cut $1)')

/** Short name without its template argument list. */
export function baseName(shortName: string): string {
  const open = shortName.indexOf('<')
  return open > 0 ? shortName.slice(0, open) : shortName
}

/** Drops namespace qualifiers, so template arguments stay readable in a box. */
export const unqualify = (text: string): string => text.replace(/(?:[\w$]+::|\(anonymous [0-9a-f]+\)::)+/g, '')

export function stereotypes(type: TypeInfo, abstract: boolean): string[] {
  const out: string[] = []
  if (type.kind !== 'class') out.push(type.kind === 'enum' ? 'enum' : type.kind)
  if (abstract) out.push('abstract')
  return out
}

export const hex = (value: number): string => `0x${(value >>> 0).toString(16).padStart(8, '0')}`

export const plural = (n: number, word: string, words = `${word}s`): string =>
  `${n.toLocaleString('en-US')} ${n === 1 ? word : words}`
