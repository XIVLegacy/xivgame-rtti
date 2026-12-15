import type { RttiModel } from '../../core/model.ts'
import { extractModel } from '../../core/extract.ts'
import { validateModel } from '../logic/validate.ts'

export interface LoadRequest {
  file: File | null
  url: string | null
}

export type LoadReply =
  | { type: 'stage'; stage: string }
  | { type: 'done'; model: RttiModel }
  /** No data file is published next to the site */
  | { type: 'absent' }
  | { type: 'error'; message: string }

const reply = (message: LoadReply): void => self.postMessage(message)

async function fromFile(file: File): Promise<RttiModel> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  if (head[0] !== 0x4d || head[1] !== 0x5a) {
    reply({ type: 'stage', stage: 'Reading JSON export' })
    return validateModel(JSON.parse(await file.text()))
  }
  reply({ type: 'stage', stage: 'Reading executable' })
  const buffer = await file.arrayBuffer()
  reply({ type: 'stage', stage: 'Hashing (SHA-256)' })
  if (!crypto.subtle) throw new Error('WebCrypto needs a secure context: serve the site over HTTPS or from localhost.')
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  return extractModel(new Uint8Array(buffer), file.name, sha256, (stage) => reply({ type: 'stage', stage }))
}

self.onmessage = async ({ data }: MessageEvent<LoadRequest>) => {
  try {
    if (data.file) return reply({ type: 'done', model: await fromFile(data.file) })
    reply({ type: 'stage', stage: 'Looking for data/rtti.json' })
    const response = await fetch(data.url!)
    if (response.status === 404) return reply({ type: 'absent' })
    if (!response.ok) throw new Error(`${data.url} returned HTTP ${response.status}`)
    reply({ type: 'stage', stage: 'Parsing data/rtti.json' })
    reply({ type: 'done', model: validateModel(await response.json()) })
  } catch (error) {
    reply({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
