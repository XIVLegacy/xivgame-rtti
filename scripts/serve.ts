// Dependency-free static server for the exported site.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'

const root = resolve(import.meta.dirname, '..', 'out')
const base = process.env.NEXT_PUBLIC_BASE_PATH || ''
const port = Number(process.env.PORT || 4173)

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

async function find(url: string): Promise<string | null> {
  let path: string
  try {
    path = decodeURIComponent(new URL(url, 'http://localhost').pathname)
  } catch {
    return null
  }
  if (base) {
    if (path !== base && !path.startsWith(`${base}/`)) return null
    path = path.slice(base.length)
  }
  const file = join(root, path.endsWith('/') || !path ? `${path}/index.html` : path)
  if (!file.startsWith(root + sep)) return null
  return (await stat(file).catch(() => null))?.isFile() ? file : null
}

createServer(async (request, response) => {
  const file = await find(request.url ?? '/')
  if (!file) {
    response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found\n')
    return
  }
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(response)
}).listen(port, '127.0.0.1', () => {
  console.log(`Serving out/ at http://localhost:${port}${base}/`)
})
