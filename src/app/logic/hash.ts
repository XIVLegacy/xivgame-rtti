export type View = 'overview' | 'type' | 'family' | 'namespace' | 'template'

export interface Route {
  view: View
  /** Type key, family key or namespace name */
  key: string
  params: Record<string, string>
}

const SEGMENTS: Record<View, string> = { overview: '', type: 'type', family: 'family', namespace: 'ns', template: 'template' }

export function formatRoute(view: View, key = '', params: Record<string, string | number | null> = {}): string {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) if (value !== null) query.set(name, String(value))
  const tail = query.toString()
  const path = view === 'overview' ? '' : `${SEGMENTS[view]}/${encodeURIComponent(key)}`
  return `#/${path}${tail ? `?${tail}` : ''}`
}

export function parseRoute(hash: string): Route {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?', 2)
  const [segment = '', ...rest] = path.split('/')
  const view = (Object.keys(SEGMENTS) as View[]).find((v) => SEGMENTS[v] === segment) ?? 'overview'
  let key = rest.join('/')
  try {
    key = decodeURIComponent(key)
  } catch {
    key = ''
  }
  return { view, key, params: Object.fromEntries(new URLSearchParams(query)) }
}
