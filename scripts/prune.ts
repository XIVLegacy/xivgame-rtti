// Turbopack also copies each worker's TypeScript source into the export, where
// nothing loads it: the workers run from bundled chunks. Delete those copies.
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const out = resolve(import.meta.dirname, '..', 'out')
const files = readdirSync(out, { recursive: true, encoding: 'utf8' })
const text = files.filter((f) => /\.(html|js|css|txt)$/.test(f)).map((f) => readFileSync(join(out, f), 'utf8'))

for (const file of files.filter((f) => f.endsWith('.ts'))) {
  const name = file.split(/[\\/]/).pop()!
  if (!text.some((t) => t.includes(name))) rmSync(join(out, file))
}
