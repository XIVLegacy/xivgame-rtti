'use client'
import { useMemo, useState } from 'react'
import { ancestorsOf, rootsOf, type Index } from '../logic/index.ts'
import { hex, plural, truncate } from '../logic/names.ts'
import { formatRoute } from '../logic/hash.ts'
import { classifyVftables, type SlotKind, type VftableInfo } from '../logic/slots.ts'
import { CopyButton, TypeLink, TypeList } from './links.tsx'
import { VirtualList } from './VirtualList.tsx'

const FLAGS: [number, string][] = [
  [0x01, 'not visible'],
  [0x02, 'ambiguous'],
  [0x04, 'private or protected'],
  [0x08, 'private or protected in complete object'],
  [0x10, 'virtual base of containing object'],
  [0x20, 'non-polymorphic'],
  [0x40, 'has hierarchy descriptor'],
]

const KINDS: SlotKind[] = ['inherited', 'overridden', 'new', 'pure']

function Table({ index, info }: { index: Index; info: VftableInfo }) {
  const { vftable, slots, comparedWith } = info
  return (
    <div className="vftable">
      <p className="mono">
        {hex(vftable.va)} <span className="dim">offset {vftable.offset}, COL {hex(vftable.colVa)}</span>
      </p>
      {vftable.forTypeId !== null && (
        <p>
          For subobject <TypeLink index={index} id={vftable.forTypeId} short max={44} />
        </p>
      )}
      <p>
        {comparedWith === null ? (
          <span className="dim">No base vftable to compare with.</span>
        ) : (
          <>
            Compared with <TypeLink index={index} id={comparedWith} short max={44} />
          </>
        )}
      </p>
      <p className="chips">
        {KINDS.map((kind) => (
          <span key={kind} className={`chip ${kind}`}>
            {slots.filter((s) => s.kind === kind).length} {kind}
          </span>
        ))}
      </p>
      <VirtualList
        count={slots.length}
        rowHeight={26}
        rows={12}
        label={`Slots of vftable at ${hex(vftable.va)}`}
        render={(i) => {
          const slot = slots[i]!
          return (
            <div className="slot mono" title={slot.baseVa === null ? undefined : `Base slot: ${hex(slot.baseVa)}`}>
              <span className="dim">{slot.index}</span>
              <span>{hex(slot.va)}</span>
              <span className={`chip ${slot.kind}`}>{slot.kind}</span>
            </div>
          )
        }}
      />
    </div>
  )
}

export function TypePanel({ index, id }: { index: Index; id: number }) {
  const type = index.model.types[id]!
  const tables = useMemo(() => classifyVftables(index, id), [index, id])
  const ancestors = useMemo(() => ancestorsOf(index, id), [index, id])
  const [table, setTable] = useState(0)
  const derived = index.derived[id]!
  const family = type.template ? index.model.templates[type.template.familyId] : undefined
  const flags = [
    type.multipleInheritance && 'multiple inheritance',
    type.virtualInheritance && 'virtual inheritance',
    type.ambiguous && 'ambiguous bases',
    !type.hasHierarchy && 'no class hierarchy descriptor',
    index.abstract[id] && 'abstract',
  ].filter(Boolean)

  return (
    <aside className="panel" aria-label="Type details">
      <header>
        <p className="dim">{type.kind}</p>
        <h1 className="mono wrap">{type.name}</h1>
        <p className="row">
          <CopyButton text={type.name} label="Copy name" />
          <CopyButton text={type.mangled} label="Copy mangled" />
          <CopyButton text={location.href} label="Copy link" />
        </p>
        <p>
          <a href={formatRoute('namespace', type.scope.join('::'))}>Namespace view</a>
        </p>
        <p className="chips">
          {rootsOf(index, id).map((root) => (
            <a key={root} className="chip" href={formatRoute('family', index.keys[root])} title={index.model.types[root]!.name}>
              Family of {truncate(index.model.types[root]!.shortName, 32)}
            </a>
          ))}
        </p>
        {flags.length > 0 && <p className="chips">{flags.map((f) => <span key={String(f)} className="chip">{f}</span>)}</p>}
      </header>

      <section>
        <h2>Direct bases ({type.bases.length})</h2>
        {type.bases.length === 0 && <p className="dim">{type.hasHierarchy ? 'This is a root class.' : 'Unknown: no hierarchy was recorded.'}</p>}
        <ul className="bases">
          {type.bases.map((base, i) => (
            <li key={i}>
              <TypeLink index={index} id={base.typeId} max={46} />
              <p className="dim mono">
                mdisp {base.mdisp}, pdisp {base.pdisp}, vdisp {base.vdisp}, attr 0x{base.attributes.toString(16)}
              </p>
              <p className="chips">
                {base.virtual && <span className="chip">virtual</span>}
                {base.nonPublic && <span className="chip">private/protected</span>}
                {FLAGS.filter(([bit]) => base.attributes & bit && bit !== 0x40).map(([bit, text]) => (
                  <span key={bit} className="chip">{text}</span>
                ))}
              </p>
            </li>
          ))}
        </ul>
        {ancestors.length > type.bases.length && (
          <details>
            <summary>All ancestors ({ancestors.length})</summary>
            <TypeList index={index} ids={ancestors} label="All ancestors" max={46} />
          </details>
        )}
      </section>

      <section>
        <h2>Derived classes ({derived.length})</h2>
        {derived.length === 0 ? <p className="dim">None recorded.</p> : <TypeList index={index} ids={derived} label="Derived classes" rows={8} max={46} />}
      </section>

      {type.template && (
        <section>
          <h2>Template arguments ({type.template.args.length})</h2>
          {family && (
            <p>
              Instantiation of <a className="mono" href={formatRoute('template', index.familyKeys[family.id])}>{family.name}</a> ({plural(family.instanceIds.length, 'instantiation')})
            </p>
          )}
          <ol className="args">
            {type.template.args.map((arg, i) => (
              <li key={i}>
                <span className="dim mono">
                  T{i + 1} ({arg.kind})
                </span>
                <p className="mono wrap">{arg.text}</p>
                {[...new Set(arg.refs)].map((ref) => (
                  <p key={ref}>
                    <TypeLink index={index} id={ref} max={46} />
                  </p>
                ))}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section>
        <h2>Vftables ({tables.length})</h2>
        {tables.length === 0 && <p className="dim">No vftable was found.</p>}
        {tables.length > 1 && (
          <div className="tabs wrapping" role="tablist">
            {tables.map((t, i) => (
              <button key={i} type="button" role="tab" aria-selected={i === table} onClick={() => setTable(i)}>
                offset {t.vftable.offset}
              </button>
            ))}
          </div>
        )}
        {tables[table] && <Table index={index} info={tables[table]} />}
        {tables.length > 0 && (
          <p className="note">
            Slots are compared by function address against the primary base. The linker can fold identical functions, so equal addresses
            do not prove inheritance. Where a vftable ends is a heuristic.
          </p>
        )}
      </section>

      <section>
        <h2>Mangled name</h2>
        <p className="mono wrap mangled">{type.mangled}</p>
        <p className="dim mono">TypeDescriptor {hex(type.typeDescriptorVa)}</p>
      </section>
    </aside>
  )
}
