'use client'
import { useMemo, useState } from 'react'
import { DiagramPane } from '../components/DiagramPane.tsx'
import { TypeList, typeHref } from '../components/links.tsx'
import { useElk } from '../components/useElk.ts'
import { autoDirection } from '../logic/elk.ts'
import { namespaceGraph } from '../logic/graph.ts'
import type { Index, NsNode } from '../logic/index.ts'
import { plural, truncate } from '../logic/names.ts'
import { formatRoute } from '../logic/hash.ts'

const PAGE = 120

export function NamespaceView({ index, ns }: { index: Index; ns: NsNode }) {
  const [nested, setNested] = useState(ns.typeIds.length === 0)
  const [budget, setBudget] = useState(PAGE)
  const graph = useMemo(() => namespaceGraph(index, ns.key, nested, budget), [index, ns, nested, budget])
  const direction = autoDirection(graph)
  const { scene, busy, error } = useElk(graph, direction)
  const title = ns.key || '(global)'

  return (
    <div className="split">
      <DiagramPane
        graph={graph}
        scene={scene}
        busy={busy}
        error={error}
        horizontal={direction === 'LEFT'}
        title={`Namespace ${title}`}
        name={`namespace-${title}`}
        href={(n) => typeHref(index, n.typeId!)}
        controls={
          <>
            <label>
              <input type="checkbox" checked={nested} onChange={(e) => setNested(e.target.checked)} />
              Include nested
            </label>
            {graph.omitted > 0 && (
              <button type="button" onClick={() => setBudget(budget + PAGE)}>
                Draw {Math.min(PAGE, graph.omitted)} more
              </button>
            )}
          </>
        }
      />
      <aside className="panel" aria-label="Namespace details">
        <header>
          <p className="dim">namespace or enclosing scope</p>
          <h1 className="mono wrap">{title}</h1>
          <p>{plural(ns.total, 'type')}, {ns.typeIds.length} declared directly here</p>
        </header>
        {ns.children.length > 0 && (
          <section>
            <h2>Nested ({ns.children.length})</h2>
            <p className="chips">
              {ns.children.slice(0, 200).map((c) => (
                <a key={c.key} className="chip" href={formatRoute('namespace', c.key)} title={c.key}>
                  {truncate(c.name, 36)} {c.total}
                </a>
              ))}
            </p>
            {ns.children.length > 200 && <p className="dim">Use the sidebar filter to reach the rest.</p>}
          </section>
        )}
        <section>
          <h2>Declared here ({ns.typeIds.length})</h2>
          {ns.typeIds.length > 0 && <TypeList index={index} ids={ns.typeIds} label={`Types in ${title}`} rows={16} max={46} />}
        </section>
      </aside>
    </div>
  )
}
