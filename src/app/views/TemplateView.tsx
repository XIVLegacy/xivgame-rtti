'use client'
import { useMemo, useState } from 'react'
import { DiagramPane } from '../components/DiagramPane.tsx'
import { TypeList, typeHref } from '../components/links.tsx'
import { templateGraph } from '../logic/graph.ts'
import type { Index } from '../logic/index.ts'
import { plural } from '../logic/names.ts'
import { templateScene } from '../logic/scene.ts'

const PAGE = 60

export function TemplateView({ index, familyId }: { index: Index; familyId: number }) {
  const family = index.model.templates[familyId]!
  const [budget, setBudget] = useState(PAGE)
  const graph = useMemo(() => templateGraph(index, familyId, budget), [index, familyId, budget])
  const scene = useMemo(() => templateScene(graph), [graph])

  return (
    <div className="split">
      <DiagramPane
        graph={graph}
        scene={scene}
        horizontal
        title={`Template ${family.name}`}
        name={`template-${family.name}`}
        href={(n) => (n.typeId === null ? null : typeHref(index, n.typeId))}
        controls={
          graph.omitted > 0 ? (
            <button type="button" onClick={() => setBudget(budget + PAGE)}>
              Draw {Math.min(PAGE, graph.omitted)} more
            </button>
          ) : null
        }
      />
      <aside className="panel" aria-label="Template details">
        <header>
          <p className="dim">template</p>
          <h1 className="mono wrap">{family.name}</h1>
          <p>
            {plural(family.arity, 'parameter')}, {plural(family.instanceIds.length, 'instantiation')}
          </p>
          <p className="note">Parameter names are not stored in RTTI. T1 to Tn number them by position.</p>
        </header>
        <section>
          <h2>Instantiations</h2>
          <TypeList index={index} ids={family.instanceIds} label="Instantiations" rows={20} max={46} short />
        </section>
      </aside>
    </div>
  )
}
