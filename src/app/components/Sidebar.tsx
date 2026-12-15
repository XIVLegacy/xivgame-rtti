'use client'
import { useMemo, useState } from 'react'
import type { Index, NsNode } from '../logic/index.ts'
import { truncate } from '../logic/names.ts'
import { formatRoute, type Route } from '../logic/hash.ts'
import { typeHref } from './links.tsx'
import { VirtualList } from './VirtualList.tsx'

const TABS = ['Namespaces', 'Templates', 'Types'] as const
type Tab = (typeof TABS)[number]

interface Row {
  node: NsNode
  depth: number
}

function flatten(node: NsNode, open: ReadonlySet<string>, depth: number, out: Row[]): Row[] {
  for (const child of node.children) {
    out.push({ node: child, depth })
    if (open.has(child.key)) flatten(child, open, depth + 1, out)
  }
  return out
}

export function Sidebar({ index, route }: { index: Index; route: Route }) {
  const [tab, setTab] = useState<Tab>('Namespaces')
  const [filter, setFilter] = useState('')
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const { model } = index
  const q = filter.trim().toLowerCase()

  const tree = useMemo(() => {
    if (!q) {
      // The path to the current namespace stays open.
      const shown = new Set(open)
      if (route.view === 'namespace') {
        for (const key of index.namespaces.keys()) if (route.key.startsWith(`${key}::`)) shown.add(key)
      }
      return flatten(index.root, shown, 0, [{ node: index.root, depth: 0 }]).map((r) => ({ ...r, open: shown.has(r.node.key) }))
    }
    return [...index.namespaces.values()]
      .filter((n) => n.key.toLowerCase().includes(q))
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((node) => ({ node, depth: 0, open: false }))
  }, [index, open, q, route])

  const templates = useMemo(
    () =>
      [...model.templates]
        .filter((f) => f.name.toLowerCase().includes(q))
        .sort((a, b) => b.instanceIds.length - a.instanceIds.length || a.name.localeCompare(b.name)),
    [model, q],
  )
  const types = useMemo(
    () => index.sortedIds.filter((id) => model.types[id]!.name.toLowerCase().includes(q)),
    [index, model, q],
  )

  const toggle = (key: string): void => {
    const next = new Set(open)
    if (!next.delete(key)) next.add(key)
    setOpen(next)
  }

  return (
    <nav className="sidebar" aria-label="Browse types">
      <div className="tabs" role="tablist">
        {TABS.map((name) => (
          <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>
            {name}
          </button>
        ))}
      </div>
      <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Filter ${tab.toLowerCase()}`} aria-label={`Filter ${tab.toLowerCase()}`} />
      {tab === 'Namespaces' && (
        <VirtualList
          count={tree.length}
          rowHeight={28}
          label="Namespaces"
          render={(i) => {
            const { node, depth, open: isOpen } = tree[i]!
            return (
              <div className="tree-row" style={{ paddingLeft: depth * 14 }}>
                {node.children.length > 0 && node.key && !q ? (
                  <button type="button" className="twist" aria-expanded={isOpen} aria-label={`Toggle ${node.name}`} onClick={() => toggle(node.key)}>
                    {isOpen ? '-' : '+'}
                  </button>
                ) : (
                  <span className="twist" />
                )}
                <a href={formatRoute('namespace', node.key)} title={node.key || '(global)'} aria-current={route.view === 'namespace' && route.key === node.key ? 'page' : undefined}>
                  {truncate(q ? node.key || '(global)' : node.name, 36)}
                </a>
                <span className="count">{node.total}</span>
              </div>
            )
          }}
        />
      )}
      {tab === 'Templates' && (
        <VirtualList
          count={templates.length}
          rowHeight={28}
          label="Template families"
          render={(i) => {
            const family = templates[i]!
            return (
              <div className="tree-row">
                <a href={formatRoute('template', index.familyKeys[family.id])} title={family.name}>
                  {truncate(family.name, 40)}
                </a>
                <span className="count">{family.instanceIds.length}</span>
              </div>
            )
          }}
        />
      )}
      {tab === 'Types' && (
        <VirtualList
          count={types.length}
          rowHeight={28}
          label="All types"
          render={(i) => {
            const type = model.types[types[i]!]!
            return (
              <div className="tree-row">
                <a href={typeHref(index, type.id)} title={type.name}>
                  {truncate(type.name, 44)}
                </a>
              </div>
            )
          }}
        />
      )}
    </nav>
  )
}
