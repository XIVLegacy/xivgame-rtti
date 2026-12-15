'use client'
import { useState } from 'react'
import type { Index } from '../logic/index.ts'
import { formatRoute } from '../logic/hash.ts'
import { truncate, unqualify } from '../logic/names.ts'
import { VirtualList } from './VirtualList.tsx'

export const typeHref = (index: Index, id: number, params = {}): string => formatRoute('type', index.keys[id], params)

export function TypeLink({ index, id, short = false, max = 70 }: { index: Index; id: number; short?: boolean; max?: number }) {
  const type = index.model.types[id]!
  return (
    <a className="mono type-link" href={typeHref(index, id)} title={type.name}>
      {truncate(short ? unqualify(type.shortName) : type.name, max)}
    </a>
  )
}

export function TypeList({ index, ids, label, rows = 10, max = 90, short = false }: { index: Index; ids: readonly number[]; label: string; rows?: number; max?: number; short?: boolean }) {
  return (
    <VirtualList count={ids.length} rowHeight={28} rows={rows} label={label} render={(i) => <TypeLink index={index} id={ids[i]!} max={max} short={short} />} />
  )
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState<string | null>(null)
  return (
    <button
      type="button"
      className="small"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(
          () => setDone('Copied'),
          () => setDone('Copy failed'),
        )
        setTimeout(() => setDone(null), 1500)
      }}
    >
      <span aria-live="polite">{done ?? label}</span>
    </button>
  )
}

export function download(name: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
