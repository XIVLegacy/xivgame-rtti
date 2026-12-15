'use client'
import { useMemo, useState } from 'react'
import { download, TypeLink } from '../components/links.tsx'
import { VirtualList } from '../components/VirtualList.tsx'
import type { Index } from '../logic/index.ts'
import { hex, truncate } from '../logic/names.ts'
import { formatRoute } from '../logic/hash.ts'
import { treemap } from '../logic/treemap.ts'

const MAP = { x: 0, y: 0, w: 1000, h: 420 }

function NamespaceMap({ index }: { index: Index }) {
  const [key, setKey] = useState('')
  const ns = index.namespaces.get(key) ?? index.root
  const cells = useMemo(() => {
    const items = ns.children.map((c) => ({ key: c.key, name: c.name, total: c.total, deeper: c.children.length > 0 }))
    if (ns.typeIds.length) items.push({ key: ns.key, name: '(declared here)', total: ns.typeIds.length, deeper: false })
    items.sort((a, b) => b.total - a.total)
    const top = items.slice(0, 60)
    const rects = treemap(top.map((i) => i.total), MAP)
    return { rest: items.length - top.length, list: top.map((item, i) => ({ ...item, rect: rects[i]! })) }
  }, [ns])

  return (
    <section className="card wide">
      <h2>Namespace map</h2>
      <p className="row">
        <button type="button" className="small" disabled={!ns.key} onClick={() => setKey('')}>
          Top
        </button>
        <a href={formatRoute('namespace', ns.key)}>Open diagram of {truncate(ns.key || '(global)', 60)}</a>
        {cells.rest > 0 && <span className="dim">{cells.rest} smaller scopes are listed in the sidebar.</span>}
      </p>
      <div className="treemap">
        {cells.list.map((cell) => {
          const { x, y, w, h } = cell.rect
          const style = { left: `${x / 10}%`, top: `${(y / MAP.h) * 100}%`, width: `${w / 10}%`, height: `${(h / MAP.h) * 100}%` }
          const label = `${cell.key || '(global)'} ${cell.name === '(declared here)' ? cell.name : ''}: ${cell.total} types`
          // Slivers keep their tooltip and accessible name, without clipped text.
          const body = w < 50 || h < 40 ? null : (
            <>
              <strong>{cell.name}</strong>
              <span>{cell.total}</span>
            </>
          )
          return cell.deeper ? (
            <button key={`d${cell.key}`} type="button" style={style} title={`${label}. Zoom in.`} aria-label={`${label}. Zoom in.`} onClick={() => setKey(cell.key)}>
              {body}
            </button>
          ) : (
            <a key={`l${cell.key}`} style={style} title={label} aria-label={label} href={formatRoute('namespace', cell.key)}>
              {body}
            </a>
          )
        })}
      </div>
    </section>
  )
}

export function Overview({ index }: { index: Index }) {
  const { model } = index
  const stats = useMemo(() => {
    const count = (test: (t: (typeof model.types)[number]) => unknown): number => model.types.filter(test).length
    return [
      ['Types', model.types.length],
      ['Classes', count((t) => t.kind === 'class')],
      ['Structs', count((t) => t.kind === 'struct')],
      ['Unions and enums', count((t) => t.kind === 'union' || t.kind === 'enum')],
      ['Template instantiations', count((t) => t.template)],
      ['Template families', model.templates.length],
      ['Abstract', index.abstract.filter(Boolean).length],
      ['Multiple inheritance', count((t) => t.multipleInheritance)],
      ['Virtual inheritance', count((t) => t.virtualInheritance)],
      ['Scopes', index.namespaces.size - 1],
      ['Vftables', model.image.vftableCount],
      ['Object locators', model.image.completeObjectLocatorCount],
    ] as const
  }, [index, model])
  const families = useMemo(() => [...model.templates].sort((a, b) => b.instanceIds.length - a.instanceIds.length), [model])
  const { image } = model
  const biggest = index.families[0]?.size ?? 1

  return (
    <div className="overview">
      <header className="view-head">
        <h1>{image.fileName}</h1>
        <p>Class hierarchy recovered from MSVC run-time type information.</p>
      </header>

      <dl className="stats">
        {stats.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value.toLocaleString('en-US')}</dd>
          </div>
        ))}
      </dl>

      <div className="cards">
        <NamespaceMap index={index} />

        <section className="card">
          <h2>Largest inheritance families ({index.families.length})</h2>
          <VirtualList
            count={index.families.length}
            rowHeight={32}
            rows={12}
            label="Inheritance families"
            render={(i) => {
              const family = index.families[i]!
              const type = model.types[family.rootId]!
              return (
                <div className="bar-row">
                  <span className="bar" style={{ width: `${(family.size / biggest) * 100}%` }} />
                  <a className="mono" href={formatRoute('family', index.keys[family.rootId])} title={type.name}>
                    {truncate(type.name, 52)}
                  </a>
                  <span className="count">{family.size}</span>
                </div>
              )
            }}
          />
        </section>

        <section className="card">
          <h2>Template families ({families.length})</h2>
          <VirtualList
            count={families.length}
            rowHeight={32}
            rows={12}
            label="Template families by size"
            render={(i) => {
              const family = families[i]!
              return (
                <div className="bar-row">
                  <span className="bar" style={{ width: `${(family.instanceIds.length / Math.max(1, families[0]!.instanceIds.length)) * 100}%` }} />
                  <a className="mono" href={formatRoute('template', index.familyKeys[family.id])} title={family.name}>
                    {truncate(family.name, 52)}
                  </a>
                  <span className="count">{family.instanceIds.length}</span>
                </div>
              )
            }}
          />
        </section>

        <section className="card">
          <h2>All types ({model.types.length.toLocaleString('en-US')})</h2>
          <VirtualList count={index.sortedIds.length} rowHeight={28} rows={12} label="All types" render={(i) => <TypeLink index={index} id={index.sortedIds[i]!} max={64} />} />
        </section>

        <section className="card">
          <h2>Image</h2>
          <dl className="facts">
            <dt>Size</dt>
            <dd>{image.size.toLocaleString('en-US')} bytes</dd>
            <dt>Image base</dt>
            <dd className="mono">{hex(image.imageBase)}</dd>
            <dt>PE timestamp</dt>
            <dd>{new Date(image.timestamp * 1000).toISOString().replace('.000Z', ' UTC').replace('T', ' ')}</dd>
            <dt>SHA-256</dt>
            <dd className="mono wrap">{image.sha256}</dd>
            <dt>_purecall</dt>
            <dd className="mono">{image.purecallVa === null ? 'not identified' : hex(image.purecallVa)}</dd>
          </dl>
          <p className="row">
            <button type="button" onClick={() => download(`${image.fileName}.rtti.json`, JSON.stringify(model), 'application/json')}>
              Export JSON
            </button>
          </p>
        </section>
      </div>
      <p className="note">
        <a href="https://github.com/XIVLegacy/xivgame-rtti">Source</a> (MIT). <a href="THIRD-PARTY-NOTICES.txt">Third-party licenses</a>.
      </p>
    </div>
  )
}
