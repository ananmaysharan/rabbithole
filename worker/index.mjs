import { parseHTML } from 'linkedom/worker'
import library from './library.generated.json'
import { linkFromKey, readPage } from '../read-publisher.mjs'
import { tracksFromRelease } from '../tracks-from-release.mjs'

const releases = new Set(library.releases)
const notFound = () => new Response('Not found', { status: 404 })
const json = (data, seconds) => Response.json(data, { headers: { 'Cache-Control': 'public, max-age=' + seconds } })

export class Tracklists {
  constructor(ctx) { this.ctx = ctx }
  async fetch(request) {
    const id = new URL(request.url).pathname.split('/').at(-1)
    const key = 'album:' + id
    const saved = await this.ctx.storage.get(key)
    if (saved) return json(saved, 86400)
    // MusicBrainz's request budget applies across all visitors and edge locations.
    const now = Date.now()
    const next = await this.ctx.storage.transaction(async txn => {
      const next = await txn.get('next') || 0
      if (next <= now) await txn.put('next', now + 1250)
      return next
    })
    if (next > now) return new Response('Please retry', { status: 429, headers: { 'Retry-After': String(Math.ceil((next - now) / 1000)) } })
    const response = await fetch('https://musicbrainz.org/ws/2/release/' + id + '?inc=recordings+artist-credits&fmt=json', {
      headers: { 'User-Agent': 'Rabbithole/1.0 (https://github.com/ananmaysharan/rabbithole)' }, signal: AbortSignal.timeout(15000)
    })
    if (!response.ok) {
      const retry = response.headers.get('Retry-After')
      if (retry || response.status === 429 || response.status === 503) {
        const delay = retry && !Number.isFinite(Number(retry)) ? Date.parse(retry) - Date.now() : 1000 * Number(retry || 5)
        await this.ctx.storage.put('next', Date.now() + Math.max(1250, delay || 5000))
      }
      return new Response(null, { status: response.status === 404 ? 404 : 503 })
    }
    const tracks = tracksFromRelease(await response.json())
    if (JSON.stringify(tracks).length < 60000) await this.ctx.storage.put(key, tracks)
    return json(tracks, 86400)
  }
}

async function api(url, env) {
  const [, , section, id, index, ...rest] = url.pathname.split('/')
  if (rest.length) return notFound()
  if (section === 'album-tracks' && index === undefined && releases.has(id)) {
    const asset = await env.ASSETS.fetch(new URL('/library/tracklists/' + id + '.json', url))
    if (asset.ok) return asset
    return env.TRACKLISTS.getByName('musicbrainz').fetch(url)
  }
  const link = section === 'reading-link' && index === undefined && linkFromKey(id)
  if (link || section === 'reading' && /^\d+$/.test(index)) {
    let href = link
    if (!href) {
      const indexByOwner = id.startsWith('album-') ? library.albumReading : library.films
      if (!Object.hasOwn(indexByOwner, id)) return notFound()
      href = indexByOwner[id][Number(index)]
    }
    if (!href) return notFound()
    const page = await readPage(href, (bytes, base, type) => {
      const charset = /charset=["']?([\w-]+)/i.exec(type)?.[1] || 'utf-8'
      const { document } = parseHTML(new TextDecoder(charset).decode(bytes))
      Object.defineProperty(document, 'baseURI', { value: base.href })
      Object.defineProperty(document, 'documentURI', { value: base.href })
      return { document }
    })
    return json(page, page.html || page.pdf ? 1800 : 60)
  }
  if (!Object.hasOwn(library.films, id)) return notFound()
  if (index !== undefined || !['credits', 'cast'].includes(section)) return notFound()
  const endpoint = new URL('https://api.themoviedb.org/3/movie/' + id + '/credits')
  endpoint.searchParams.set('api_key', env.TMDB_API_KEY)
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(8000) })
  if (!response.ok) return new Response(null, { status: 502 })
  const { cast, crew } = await response.json()
  if (section === 'cast') return json([...new Map(cast.map(p => [p.id, p.name])).values()], 3600)
  return json({ cast: cast.map(({ id, name, character, profile_path }) => ({ id, name, character, profile_path })),
    crew: crew.map(({ id, name, job, profile_path }) => ({ id, name, job, profile_path })) }, 3600)
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } })
    url.search = ''
    const cache = caches.default
    const cached = await cache.match(url)
    if (cached) return cached
    try {
      const response = await api(url, env)
      if (response.ok) ctx.waitUntil(cache.put(url, response.clone()))
      return response
    } catch { return new Response(null, { status: 502 }) }
  }
}
