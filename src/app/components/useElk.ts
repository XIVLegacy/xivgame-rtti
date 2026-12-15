'use client'
import ELK, { type ELK as Elk } from 'elkjs/lib/elk-api.js'
import { useEffect, useRef, useState } from 'react'
import { fromElk, toElk, type Direction } from '../logic/elk.ts'
import type { Graph } from '../logic/graph.ts'
import type { Scene } from '../logic/scene.ts'

interface Engine {
  elk: Elk
  /** Rejects if the worker cannot load or dies, which elk-api never reports */
  dead: Promise<never>
}

function create(): Engine {
  let fail: (error: Error) => void = () => {}
  const dead = new Promise<never>((_, reject) => (fail = reject))
  // Handled through the race below; this keeps an idle failure from going unhandled
  dead.catch(() => {})
  const elk = new ELK({
    workerFactory: () => {
      const worker = new Worker(new URL('../workers/layout.worker.ts', import.meta.url))
      worker.addEventListener('error', (event) => fail(new Error(event.message || 'the layout worker failed to load')))
      return worker
    },
  })
  return { elk, dead }
}

/** Layout in a worker. A superseded run is abandoned by terminating its worker. */
export function useElk(graph: Graph, direction: Direction): { scene: Scene | null; busy: boolean; error: string | null } {
  const [done, setDone] = useState<{ graph: Graph; direction: Direction; scene: Scene | null; error: string | null } | null>(null)
  const elk = useRef<Engine | null>(null)

  useEffect(() => {
    const engine = (elk.current ??= create())
    let finished = false
    let live = true
    Promise.race([engine.elk.layout(toElk(graph, direction)), engine.dead]).then(
      (laid) => {
        finished = true
        if (live) setDone({ graph, direction, scene: fromElk(graph, laid), error: null })
      },
      (error: unknown) => {
        finished = true
        // A broken worker is not reused
        engine.elk.terminateWorker()
        if (elk.current === engine) elk.current = null
        if (live) setDone({ graph, direction, scene: null, error: String(error) })
      },
    )
    return () => {
      live = false
      if (!finished) {
        engine.elk.terminateWorker()
        elk.current = null
      }
    }
  }, [graph, direction])

  useEffect(
    () => () => {
      elk.current?.elk.terminateWorker()
      elk.current = null
    },
    [],
  )

  const busy = done?.graph !== graph || done.direction !== direction
  return { scene: done?.scene ?? null, busy, error: busy ? null : done.error }
}
