'use client'
import { useMemo, useState } from 'react'
import { DiagramPane } from '../components/DiagramPane.tsx'
import { typeHref } from '../components/links.tsx'
import { TypePanel } from '../components/TypePanel.tsx'
import { useElk } from '../components/useElk.ts'
import { autoDirection, type Direction } from '../logic/elk.ts'
import { CHILD_PAGE, classGraph } from '../logic/graph.ts'
import type { Index } from '../logic/index.ts'
import { formatRoute } from '../logic/hash.ts'
import type { SceneNode } from '../logic/scene.ts'

const BUDGET = 150

export function ClassView({ index, id, params }: { index: Index; id: number; params: Record<string, string> }) {
  const depth = Math.max(0, Math.min(9, Number(params.depth ?? 1) || 0))
  const templateArgs = params.args === '1'
  const slots = params.slots === '1'
  const layout = params.layout ?? 'auto'
  const [limits, setLimits] = useState<ReadonlyMap<number, number>>(new Map())
  const [budget, setBudget] = useState(BUDGET)
  // What is being typed, which may be empty, while the URL keeps the last number
  const [draft, setDraft] = useState<string | null>(null)

  const graph = useMemo(
    () => classGraph(index, id, { depth, templateArgs, slots, limits, budget }),
    [index, id, depth, templateArgs, slots, limits, budget],
  )
  const direction: Direction = layout === 'vertical' ? 'UP' : layout === 'horizontal' ? 'LEFT' : autoDirection(graph)
  const { scene, busy, error } = useElk(graph, direction)

  /** Options live in the URL, without adding history entries. */
  const set = (patch: Record<string, string | null>): void => {
    history.replaceState(null, '', formatRoute('type', index.keys[id], { ...params, ...patch }))
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  }

  const limit = (node: SceneNode, value: number): void => setLimits(new Map(limits).set(node.typeId!, value))

  return (
    <div className="split">
      <DiagramPane
        graph={graph}
        scene={scene}
        busy={busy}
        error={error}
        horizontal={direction === 'LEFT'}
        title={`Class diagram of ${index.model.types[id]!.name}`}
        name={index.model.types[id]!.name}
        href={(n) => (n.typeId === null || n.typeId === id ? null : typeHref(index, n.typeId, { depth: params.depth ?? null, args: params.args ?? null, slots: params.slots ?? null }))}
        page={CHILD_PAGE}
        onMore={(n) => {
          const shown = index.derived[n.typeId!]!.length - n.hidden
          setBudget((b) => Math.max(b, graph.nodes.length + CHILD_PAGE))
          limit(n, shown + CHILD_PAGE)
        }}
        onCollapse={(n) => limit(n, 0)}
        controls={
          <>
            <label>
              Depth
              <input
                type="number"
                min={0}
                max={9}
                value={draft ?? depth}
                onChange={(e) => {
                  setDraft(e.target.value)
                  if (e.target.value === '') return
                  setLimits(new Map())
                  set({ depth: String(Math.max(0, Math.min(9, Math.trunc(Number(e.target.value)) || 0))) })
                }}
                onBlur={() => setDraft(null)}
              />
            </label>
            <label>
              <input type="checkbox" checked={templateArgs} onChange={(e) => set({ args: e.target.checked ? '1' : null })} />
              Template args
            </label>
            <label>
              <input type="checkbox" checked={slots} onChange={(e) => set({ slots: e.target.checked ? '1' : null })} />
              Vftable slots
            </label>
            <label>
              Layout
              <select value={layout} onChange={(e) => set({ layout: e.target.value === 'auto' ? null : e.target.value })}>
                <option value="auto">Auto</option>
                <option value="vertical">Vertical</option>
                <option value="horizontal">Horizontal</option>
              </select>
            </label>
            {graph.omitted > 0 && graph.nodes.length >= budget && (
              <button type="button" onClick={() => setBudget(budget + BUDGET)}>
                Raise node limit
              </button>
            )}
          </>
        }
      />
      <TypePanel index={index} id={id} />
    </div>
  )
}
