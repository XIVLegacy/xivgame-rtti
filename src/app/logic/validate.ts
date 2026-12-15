import { SCHEMA_VERSION, type RttiModel } from '../../core/model.ts'

const KINDS = new Set<unknown>(['class', 'struct', 'union', 'enum'])
const ARG_KINDS = new Set<unknown>(['type', 'value', 'symbol', 'other'])
/** Largest Unix time a Date can show */
const MAX_TIME = 8.64e12

type Fields = Record<string, unknown>

const object = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v)
const uint = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 0
const int = (v: unknown): boolean => Number.isSafeInteger(v)
const text = (v: unknown): boolean => typeof v === 'string'
const flag = (v: unknown): boolean => typeof v === 'boolean'
const every = (v: unknown, test: (item: unknown) => boolean): boolean => Array.isArray(v) && v.every(test)

/** Checks everything the views and exporters read, so a bad import fails with a message. */
export function validateModel(value: unknown): RttiModel {
  const fail = (why: string): never => {
    throw new Error(`Not a usable RTTI export: ${why}`)
  }
  if (!object(value)) return fail('not a JSON object')
  if (value.schema !== SCHEMA_VERSION) fail(`schema ${String(value.schema)}, expected ${SCHEMA_VERSION}`)
  const { image, types, templates } = value
  if (!object(image) || !Array.isArray(types) || !Array.isArray(templates)) return fail('missing image, types or templates')

  const sizes = ['size', 'imageBase', 'timestamp', 'vftableCount', 'completeObjectLocatorCount']
  if (!text(image.fileName) || !text(image.sha256) || !sizes.every((k) => uint(image[k]))) fail('bad image record')
  if ((image.timestamp as number) > MAX_TIME) fail('bad image timestamp')
  if (image.purecallVa !== null && !uint(image.purecallVa)) fail('bad purecall address')

  const id = (v: unknown): boolean => uint(v) && (v as number) < types.length
  const base = (v: unknown): boolean =>
    object(v) && id(v.typeId) && int(v.mdisp) && int(v.pdisp) && int(v.vdisp) && uint(v.attributes) && flag(v.virtual) && flag(v.nonPublic)
  const vftable = (v: unknown): boolean =>
    object(v) && uint(v.va) && uint(v.colVa) && uint(v.offset) && (v.forTypeId === null || id(v.forTypeId)) && every(v.slots, uint)
  const arg = (v: unknown): boolean => object(v) && ARG_KINDS.has(v.kind) && text(v.text) && every(v.refs, id)

  types.forEach((t, i) => {
    const bad = (what: string): never => fail(`types[${i}] ${what}`)
    if (!object(t) || t.id !== i) return bad('has the wrong id')
    if (!text(t.name) || !text(t.shortName) || !text(t.mangled)) bad('has no name')
    if (!KINDS.has(t.kind)) bad('has an unknown kind')
    if (!every(t.scope, text) || !uint(t.typeDescriptorVa)) bad('is incomplete')
    if (!['multipleInheritance', 'virtualInheritance', 'ambiguous', 'hasHierarchy'].every((k) => flag(t[k]))) bad('is incomplete')
    if (!every(t.bases, base)) bad('has a bad base record or a base outside the type list')
    if (!every(t.vftables, vftable)) bad('has a bad vftable record')
    const template = t.template
    if (template !== null && !(object(template) && uint(template.familyId) && (template.familyId as number) < templates.length && every(template.args, arg)))
      bad('has a bad template record')
  })
  templates.forEach((f, i) => {
    if (!object(f) || f.id !== i || !text(f.name) || !uint(f.arity) || (f.arity as number) > 4096 || !every(f.instanceIds, id))
      fail(`templates[${i}] is inconsistent`)
  })
  return value as unknown as RttiModel
}
