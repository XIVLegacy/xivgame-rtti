'use client'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

interface Props {
  count: number
  rowHeight: number
  render: (index: number) => ReactNode
  label: string
  /** Visible rows before scrolling; omit to fill the parent */
  rows?: number
}

/** Fixed-height windowing. Arrow keys move between rows, including unrendered ones. */
export function VirtualList({ count, rowHeight, render, label, rows }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState(0)
  const [height, setHeight] = useState(400)
  const wanted = useRef<number | null>(null)

  useEffect(() => {
    const node = ref.current!
    const observer = new ResizeObserver(() => setHeight(node.clientHeight))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const first = Math.max(0, Math.floor(scroll / rowHeight) - 6)
  const last = Math.min(count, Math.ceil((scroll + height) / rowHeight) + 6)

  const focusRow = (i: number): boolean => {
    const target = ref.current?.querySelector<HTMLElement>(`[data-row="${i}"] :is(a, button)`)
    target?.focus({ preventScroll: true })
    return target !== null && target !== undefined
  }
  useEffect(() => {
    if (wanted.current !== null && focusRow(wanted.current)) wanted.current = null
  })

  const onKey = (event: KeyboardEvent): void => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-row]')
    if (!row) return
    const at = Number(row.dataset.row)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: count - 1 }[event.key]
    if (to === undefined || to < 0 || to >= count) return
    event.preventDefault()
    const node = ref.current!
    const top = to * rowHeight
    if (top < node.scrollTop) node.scrollTop = top
    else if (top + rowHeight > node.scrollTop + node.clientHeight) node.scrollTop = top + rowHeight - node.clientHeight
    if (!focusRow(to)) wanted.current = to
  }

  return (
    <div
      ref={ref}
      className="vlist"
      style={rows === undefined ? undefined : { height: Math.min(count, rows) * rowHeight + 2 }}
      onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
      onKeyDown={onKey}
    >
      <ul aria-label={label} style={{ height: count * rowHeight }}>
        {Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i).map((i) => (
          <li
            key={i}
            data-row={i}
            aria-posinset={i + 1}
            aria-setsize={count}
            style={{ top: i * rowHeight, height: rowHeight }}
          >
            {render(i)}
          </li>
        ))}
      </ul>
    </div>
  )
}
