// Shared contract between the extractor, the CLI and the web app.
// Plain JSON only. Relative imports use explicit .ts extensions so node can run them.

export const SCHEMA_VERSION = 1

export interface RttiModel {
  schema: number
  image: ImageInfo
  /** types[i].id === i */
  types: TypeInfo[]
  templates: TemplateFamily[]
}

export interface ImageInfo {
  fileName: string
  size: number
  sha256: string
  imageBase: number
  /** PE header TimeDateStamp, seconds since the epoch */
  timestamp: number
  vftableCount: number
  completeObjectLocatorCount: number
  /** VA of the CRT _purecall stub when identified */
  purecallVa: number | null
}

export type TypeKind = 'class' | 'struct' | 'union' | 'enum'

export interface TypeInfo {
  id: number
  mangled: string
  /** Full demangled name without the class/struct keyword, e.g. A::B<C::D, 4> */
  name: string
  kind: TypeKind
  /** Enclosing scopes, outermost first. Template scopes carry their arguments */
  scope: string[]
  /** Unqualified name, including template arguments */
  shortName: string
  typeDescriptorVa: number
  /** Direct bases in BaseClassArray order */
  bases: BaseRef[]
  vftables: Vftable[]
  /** From the ClassHierarchyDescriptor; all false when the type has none */
  multipleInheritance: boolean
  virtualInheritance: boolean
  ambiguous: boolean
  /** True when a ClassHierarchyDescriptor was found, so an empty bases list means "root" */
  hasHierarchy: boolean
  template: TemplateInstance | null
}

export interface BaseRef {
  typeId: number
  /** PMD displacement triple */
  mdisp: number
  pdisp: number
  vdisp: number
  /** Raw BaseClassDescriptor attribute bits */
  attributes: number
  virtual: boolean
  /** Private or protected inheritance */
  nonPublic: boolean
}

export interface Vftable {
  va: number
  colVa: number
  /** CompleteObjectLocator offset of this vfptr within the complete object */
  offset: number
  /** The base subobject that owns this vftable, when it can be determined */
  forTypeId: number | null
  /** Function VAs. The end of a vftable is heuristic */
  slots: number[]
}

export interface TemplateInstance {
  /** Index into RttiModel.templates */
  familyId: number
  args: TemplateArg[]
}

export interface TemplateArg {
  kind: 'type' | 'value' | 'symbol' | 'other'
  text: string
  /** Ids of RTTI types that this argument mentions at any depth */
  refs: number[]
}

export interface TemplateFamily {
  id: number
  /** Qualified template name without arguments, e.g. A::B */
  name: string
  /** Largest argument count seen across instantiations */
  arity: number
  instanceIds: number[]
}
