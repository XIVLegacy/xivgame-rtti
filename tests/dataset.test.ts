import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { validateModel } from '../src/app/logic/validate.ts'

describe('bundled dataset', () => {
  it('is accepted by the loader', () => {
    const json: unknown = JSON.parse(readFileSync(new URL('../public/data/rtti.json', import.meta.url), 'utf8'))
    expect(validateModel(json).types.length).toBeGreaterThan(0)
  })
})
