'use client'
import { useMemo, useState } from 'react'
import { DiagramPane } from '../components/DiagramPane.tsx'
import { TypeLink, typeHref } from '../components/links.tsx'
import { familyGraph } from '../logic/graph.ts'
import { descendantsOf, type Index } from '../logic/index.ts'
import { plural } from '../logic/names.ts'
import { treeScene } from '../logic/scene.ts'

const BUDGET = 350
/** Above this, one SVG stops being usable. */
const CEILING = 2500

export function FamilyView({ index, id }: { index: Index; id: number }) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set())
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set())
  const [budget, setBudget] = useState(BUDGET)
  const size = useMemo(() => descendantsOf(index, id).length + 1, [index, id])
  const graph = useMemo(() => familyGraph(index, id, { budget, collapsed, expanded }), [index, id, budget, collapsed, expanded])
  const scene = useMemo(() => treeScene(graph), [graph])

  return (
    <div className="single">
      <header className="view-head">
        <h1>Inheritance family</h1>
        <p>
          Root <TypeLink index={index} id={id} /> with {plural(size - 1, 'descendant')}
        </p>
      </header>
      <DiagramPane
        graph={graph}
        scene={scene}
        compact
        horizontal
        title={`Family of ${index.model.types[id]!.name}`}
        name={`family-${index.model.types[id]!.name}`}
        href={(n) => typeHref(index, n.typeId!)}
        onMore={(n) => {
          const next = new Set(collapsed)
          next.delete(n.typeId!)
          setCollapsed(next)
          if (graph.nodes.length < CEILING) setExpanded(new Set(expanded).add(n.typeId!))
        }}
        onCollapse={(n) => setCollapsed(new Set(collapsed).add(n.typeId!))}
        controls={
          <>
            {size > budget && (
              <button
                type="button"
                onClick={() => {
                  setCollapsed(new Set())
                  setBudget(Math.min(CEILING, size))
                }}
              >
                {size <= CEILING ? `Show all ${size}` : `Show ${CEILING}`}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setCollapsed(new Set(index.derived[id]!.filter((c) => index.derived[c]!.length > 0)))
                setExpanded(new Set())
                setBudget(BUDGET)
              }}
            >
              Collapse branches
            </button>
            <button
              type="button"
              onClick={() => {
                setCollapsed(new Set())
                setExpanded(new Set())
                setBudget(BUDGET)
              }}
            >
              Reset
            </button>
          </>
        }
      />
    </div>
  )
}
