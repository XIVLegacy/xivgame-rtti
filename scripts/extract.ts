// Usage: npm run extract -- <exe> [out]
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractModel } from '../src/core/extract.ts'

const [input, output] = process.argv.slice(2)
if (!input) {
  console.error('usage: npm run extract -- <exe> [out]')
  process.exit(2)
}

const out = output ? resolve(output) : fileURLToPath(new URL('../public/data/rtti.json', import.meta.url))

try {
  const started = performance.now()
  const bytes = readFileSync(input)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const model = extractModel(bytes, basename(input), sha256)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, JSON.stringify(model))
  const { vftableCount, completeObjectLocatorCount, purecallVa } = model.image
  console.log(
    `${model.types.length} types, ${model.templates.length} template families, ` +
      `${vftableCount} vftables, ${completeObjectLocatorCount} COLs, ` +
      `purecall ${purecallVa === null ? 'not found' : '0x' + purecallVa.toString(16)}`,
  )
  console.log(`wrote ${out} in ${((performance.now() - started) / 1000).toFixed(2)}s`)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
