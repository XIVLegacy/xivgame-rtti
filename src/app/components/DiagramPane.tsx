'use client'
import { useRef, useState, type ReactNode } from 'react'
import { mermaidLimit, toMermaid, toPlantUml } from '../logic/export.ts'
import type { Graph } from '../logic/graph.ts'
import { DIAGRAM_CSS } from '../logic/style.ts'
import { Diagram, Markers, type DiagramHandle, type DiagramProps } from './Diagram.tsx'
import { download } from './links.tsx'

/** A standalone SVG: rules with the current theme's colours resolved, sized to the drawing. */
function serialize(svg: SVGSVGElement, width: number, height: number): string {
  const styles = getComputedStyle(svg)
  const css = DIAGRAM_CSS.replace(/var\((--[\w-]+)\)/g, (_, name: string) => styles.getPropertyValue(name).trim())
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.querySelector('[data-view]')!.setAttribute('transform', 'translate(20,20)')
  clone.querySelectorAll('.btn').forEach((b) => b.remove())
  const w = Math.ceil(width + 40)
  const h = Math.ceil(height + 40)
  for (const [name, value] of Object.entries({ xmlns: 'http://www.w3.org/2000/svg', width: w, height: h, viewBox: `0 0 ${w} ${h}`, class: 'dg' })) {
    clone.setAttribute(name, String(value))
  }
  clone.removeAttribute('tabindex')
  clone.removeAttribute('aria-label')
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = css
  const back = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  back.setAttribute('width', '100%')
  back.setAttribute('height', '100%')
  back.setAttribute('style', `fill: ${styles.getPropertyValue('--canvas').trim()}`)
  clone.prepend(style, back)
  return new XMLSerializer().serializeToString(clone)
}

function Legend() {
  const sample = (kind: 'generalization' | 'dependency', extra: boolean, text: string) => (
    <li>
      <svg className="dg" width="44" height="16" aria-hidden="true">
        <path className={`edge ${kind}${extra ? ' extra' : ''}`} d="M2,8 L40,8" markerEnd={`url(#lg-${kind === 'generalization' ? 'tri' : 'open'})`} />
      </svg>
      {text}
    </li>
  )
  return (
    <details className="legend">
      <summary>Legend</summary>
      <svg className="dg" width="0" height="0" aria-hidden="true">
        <Markers id="lg" />
      </svg>
      <ul>
        {sample('generalization', false, 'Generalization: derived to base')}
        {sample('generalization', true, 'Additional base (tree views)')}
        {sample('dependency', false, 'Dependency or <<bind>>')}
        <li>Italic name, &lt;&lt;abstract&gt;&gt;: has a pure virtual slot</li>
        <li>Dashed box: outside the set being viewed</li>
        <li>&lt;&lt;virtual&gt;&gt;, private/protected: inheritance mode</li>
      </ul>
    </details>
  )
}

interface Props extends Omit<DiagramProps, 'handle' | 'scene' | 'label'> {
  graph: Graph
  scene: DiagramProps['scene'] | null
  title: string
  /** File name stem for exports */
  name: string
  horizontal: boolean
  busy?: boolean
  error?: string | null
  controls?: ReactNode
}

export function DiagramPane({ graph, scene, title, name, horizontal, busy, error, controls, ...diagram }: Props) {
  const handle = useRef<DiagramHandle>(null)
  // Tied to the graph it was about, so it goes away when the diagram changes
  const [warning, setWarning] = useState<{ graph: Graph; text: string } | null>(null)
  const mermaid = (): void => {
    const text = toMermaid(graph, horizontal)
    const limit = mermaidLimit(text, graph.edges.length)
    setWarning(limit ? { graph, text: limit } : null)
    download(`${file}.mmd`, text, 'text/plain')
  }
  const file = name.replace(/[^\w.-]+/g, '_').slice(0, 80) || 'diagram'
  return (
    <section className="pane" aria-label={title} aria-busy={busy}>
      <div className="toolbar">
        {controls}
        <span className="spacer" />
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => handle.current?.zoomBy(0.8)}>
          -
        </button>
        <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => handle.current?.zoomBy(1.25)}>
          +
        </button>
        <button type="button" onClick={() => handle.current?.fit()}>
          Fit
        </button>
        <span className="group" role="group" aria-label="Export diagram">
          <button type="button" disabled={!scene || busy} onClick={() => scene && download(`${file}.svg`, serialize(handle.current!.svg(), scene.width, scene.height), 'image/svg+xml')}>
            SVG
          </button>
          <button type="button" onClick={() => download(`${file}.puml`, toPlantUml(graph, horizontal), 'text/plain')}>
            PlantUML
          </button>
          <button type="button" onClick={mermaid}>
            Mermaid
          </button>
        </span>
      </div>
      <div className="stage">
        {scene && <Diagram {...diagram} scene={scene} label={title} handle={handle} />}
        {(busy || !scene) && !error && <p className="overlay" role="status">Laying out {graph.nodes.length} types...</p>}
        {error && <p className="overlay error" role="alert">Layout failed: {error}</p>}
        {warning?.graph === graph && !busy && (
          <p className="overlay" role="status">
            {warning.text}
          </p>
        )}
        <Legend />
        <p className="tally">
          {graph.nodes.length} drawn{graph.omitted > 0 && `, ${graph.omitted} not shown`}
        </p>
      </div>
    </section>
  )
}
