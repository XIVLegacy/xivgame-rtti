'use client'
import { useState } from 'react'

interface Props {
  status: string
  error: string | null
  busy: boolean
  onFile: (file: File) => void
  /** Set when there is a loaded model to go back to */
  onCancel?: () => void
}

export function Loader({ status, error, busy, onFile, onCancel }: Props) {
  const [over, setOver] = useState(false)
  return (
    <main className="loader">
      <h1>RTTI class diagrams</h1>
      <p>
        UML diagrams recovered from the run-time type information of a 32-bit MSVC executable, such as <code>ffxivgame.exe</code>.
      </p>
      {busy ? (
        <p className="progress" role="status">
          {status}...
        </p>
      ) : (
        <label
          className={over ? 'drop over' : 'drop'}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            const file = e.dataTransfer.files[0]
            if (file) onFile(file)
          }}
        >
          <strong>Drop ffxivgame.exe or an exported JSON here</strong>
          <span>or choose a file</span>
          <input type="file" accept=".exe,.json,application/json" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        </label>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {onCancel && (
        <p>
          <button type="button" onClick={onCancel}>
            Cancel and keep the current data
          </button>
        </p>
      )}
      <p className="dim">The file is parsed in your browser. Nothing is uploaded.</p>
      <p>
        <a href="?fixture">Or explore a small synthetic example</a>
      </p>
      <p className="note">
        <a href="https://github.com/XIVLegacy/xivgame-rtti">Source</a> (MIT). <a href="THIRD-PARTY-NOTICES.txt">Third-party licenses</a>.
      </p>
    </main>
  )
}
