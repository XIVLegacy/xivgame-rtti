'use client'
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Index } from '../logic/index.ts'
import { truncate } from '../logic/names.ts'
import { buildSearch, search } from '../logic/search.ts'
import { typeHref } from './links.tsx'

export function SearchBox({ index }: { index: Index }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const listId = useId()
  const entries = useMemo(() => buildSearch(index.model.types), [index])
  const deferred = useDeferredValue(query)
  const result = useMemo(() => search(entries, deferred, 60), [entries, deferred])
  const shown = open && query.trim() !== ''

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      const typing = (event.target as HTMLElement).closest('input, textarea, select')
      if ((event.key === 'k' && (event.ctrlKey || event.metaKey)) || (event.key === '/' && !typing)) {
        event.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const go = (id: number): void => {
    location.hash = typeHref(index, id)
    setQuery('')
    setOpen(false)
    input.current?.blur()
  }

  return (
    <div className="search">
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Search types"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={shown && result.ids.length ? `${listId}-${active}` : undefined}
        placeholder="Search types  ( / )"
        spellCheck={false}
        autoComplete="off"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key]
          if (step !== undefined) {
            e.preventDefault()
            setOpen(true)
            setActive((a) => Math.max(0, Math.min(result.ids.length - 1, a + step)))
          } else if (e.key === 'Enter') {
            // Enter can arrive before the deferred results catch up with the input.
            const id = (deferred === query ? result : search(entries, query, 60)).ids[active]
            if (id !== undefined) go(id)
          } else if (e.key === 'Escape') setOpen(false)
        }}
      />
      {shown && (
        <div className="search-pop">
          <p className="dim" aria-live="polite">
            {result.total === 0
              ? 'No types match.'
              : `${result.total.toLocaleString('en-US')} matches${result.total > result.ids.length ? `, best ${result.ids.length} shown` : ''}`}
          </p>
          <ul ref={list} id={listId} role="listbox" aria-label="Matching types">
            {result.ids.map((id, i) => {
              const type = index.model.types[id]!
              return (
                <li
                  key={id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  title={type.name}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(id)}
                >
                  <span className="mono">{truncate(type.shortName, 72)}</span>
                  <span className="mono dim">{truncate(type.scope.join('::'), 72) || '(global)'}</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
