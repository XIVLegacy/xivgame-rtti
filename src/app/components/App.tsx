'use client'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { RttiModel } from '../../core/model.ts'
import { fixtureModel } from '../fixture.ts'
import { buildIndex, type Index } from '../logic/index.ts'
import { parseRoute, type Route } from '../logic/hash.ts'
import type { LoadReply, LoadRequest } from '../workers/load.worker.ts'
import { ClassView } from '../views/ClassView.tsx'
import { FamilyView } from '../views/FamilyView.tsx'
import { NamespaceView } from '../views/NamespaceView.tsx'
import { Overview } from '../views/Overview.tsx'
import { TemplateView } from '../views/TemplateView.tsx'
import { Loader } from './Loader.tsx'
import { SearchBox } from './SearchBox.tsx'
import { Sidebar } from './Sidebar.tsx'

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

const subscribe = (notify: () => void): (() => void) => {
  window.addEventListener('hashchange', notify)
  return () => window.removeEventListener('hashchange', notify)
}

function toggleTheme(): void {
  const root = document.documentElement
  const current = root.dataset.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  root.dataset.theme = current === 'dark' ? 'light' : 'dark'
  try {
    localStorage.setItem('theme', root.dataset.theme)
  } catch {
    // Private browsing: the choice lasts for this page only.
  }
}

type Side = 'left' | 'right'

function PaneToggle({ side, hidden, onToggle }: { side: Side; hidden: boolean; onToggle: () => void }) {
  const label = `${hidden ? 'Show' : 'Hide'} ${side === 'left' ? 'browse' : 'details'} pane`
  return (
    <button type="button" className={`pane-toggle ${side}`} aria-label={label} aria-pressed={!hidden} title={label} onClick={onToggle}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor" />
        <rect x={side === 'left' ? 3 : 9.5} y="4" width="3.5" height="8" fill={hidden ? 'none' : 'currentColor'} stroke="currentColor" />
      </svg>
    </button>
  )
}

function View({ index, route }: { index: Index; route: Route }) {
  const missing = (
    <div className="single">
      <p className="error">
        That item is not in this data set. <a href="#/">Back to the overview</a>
      </p>
    </div>
  )
  // Keyed, so expansion state never carries over to another subject.
  const key = `${route.view}/${route.key}`
  switch (route.view) {
    case 'type':
    case 'family': {
      const id = index.byKey.get(route.key)
      if (id === undefined) return missing
      return route.view === 'type' ? <ClassView key={key} index={index} id={id} params={route.params} /> : <FamilyView key={key} index={index} id={id} />
    }
    case 'namespace': {
      const ns = index.namespaces.get(route.key)
      return ns ? <NamespaceView key={key} index={index} ns={ns} /> : missing
    }
    case 'template': {
      const id = index.familyByKey.get(route.key)
      return id === undefined ? missing : <TemplateView key={key} index={index} familyId={id} />
    }
    default:
      return <Overview index={index} />
  }
}

export function App() {
  const [model, setModel] = useState<RttiModel | null>(null)
  const [busy, setBusy] = useState(true)
  const [status, setStatus] = useState('Starting')
  const [error, setError] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  // The file chooser over a loaded model, which is kept until another one loads
  const [picking, setPicking] = useState(false)
  const [hidden, setHidden] = useState<Record<Side, boolean>>({ left: false, right: false })
  const worker = useRef<Worker | null>(null)
  const hash = useSyncExternalStore(subscribe, () => location.hash, () => '')
  const route = useMemo(() => parseRoute(hash), [hash])
  const index = useMemo(() => (model ? buildIndex(model) : null), [model])

  const load = (request: LoadRequest): void => {
    worker.current?.terminate()
    const next = new Worker(new URL('../workers/load.worker.ts', import.meta.url))
    worker.current = next
    setBusy(true)
    setError(null)
    const finish = (message: string | null): void => {
      setBusy(false)
      setError(message)
      next.terminate()
    }
    next.onmessage = ({ data }: MessageEvent<LoadReply>) => {
      if (data.type === 'stage') return setStatus(data.stage)
      if (data.type === 'done') {
        setModel(data.model)
        setPicking(false)
        // Keys from the previous file mean nothing in the new one
        if (request.file) location.hash = '#/'
      }
      finish(data.type === 'error' ? data.message : null)
    }
    next.onerror = (event) => finish(event.message || 'The loader worker failed to start.')
    next.postMessage(request)
  }

  useEffect(() => {
    if (new URLSearchParams(location.search).has('fixture')) {
      setModel(fixtureModel())
      setBusy(false)
    } else load({ file: null, url: new URL(`${BASE}/data/rtti.json`, location.href).href })
    return () => worker.current?.terminate()
  }, [])

  const closePicker = (): void => {
    worker.current?.terminate()
    setBusy(false)
    setError(null)
    setPicking(false)
  }

  // Read after mount so the prerendered markup still matches
  useEffect(() => {
    try {
      setHidden({ left: localStorage.getItem('hide-left') === '1', right: localStorage.getItem('hide-right') === '1' })
    } catch {
      // Storage is unavailable: both panes start open.
    }
  }, [])

  const togglePane = (side: Side): void => {
    const next = !hidden[side]
    setHidden({ ...hidden, [side]: next })
    try {
      localStorage.setItem(`hide-${side}`, next ? '1' : '0')
    } catch {
      // The choice lasts for this page only.
    }
  }

  // Back and Forward leave the chooser, abandoning any load it started
  useEffect(() => {
    if (picking) closePicker()
  }, [hash])

  useEffect(() => {
    setMenu(false)
    const name = index && route.view === 'type' ? index.model.types[index.byKey.get(route.key) ?? -1]?.shortName : null
    document.title = name ? `${name.slice(0, 60)} - RTTI diagrams` : 'RTTI class diagrams'
  }, [index, route.view, route.key])

  if (!index || picking) {
    return <Loader status={status} error={error} busy={busy} onFile={(file) => load({ file, url: null })} onCancel={index ? closePicker : undefined} />
  }

  return (
    <div className={['app', menu && 'menu-open', hidden.left && 'no-left', hidden.right && 'no-right'].filter(Boolean).join(' ')}>
      <a className="skip" href="#main" onClick={(e) => {
        e.preventDefault()
        document.getElementById('main')?.focus()
      }}>
        Skip to content
      </a>
      <header className="topbar">
        <PaneToggle side="left" hidden={hidden.left} onToggle={() => togglePane('left')} />
        <button type="button" className="menu-button" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          Browse
        </button>
        <a className="brand" href="#/" aria-label="ffxivgame.exe RTTI, overview">
          <span>ffxivgame.exe </span>RTTI
        </a>
        <SearchBox index={index} />
        <button type="button" onClick={() => {
          setError(null)
          setPicking(true)
        }}>
          Open file
        </button>
        <button type="button" onClick={toggleTheme}>
          Theme
        </button>
        {(route.view === 'type' || route.view === 'namespace' || route.view === 'template') && (
          <PaneToggle side="right" hidden={hidden.right} onToggle={() => togglePane('right')} />
        )}
      </header>
      <Sidebar index={index} route={route} />
      <main id="main" tabIndex={-1}>
        <View index={index} route={route} />
      </main>
    </div>
  )
}
