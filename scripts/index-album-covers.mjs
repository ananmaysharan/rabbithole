import { readFile } from 'node:fs/promises'
import { buildLibrary } from '../music-library.js'
import { apiClient, saveJson } from './music-http.mjs'
import { cachedCover, cachedThumbnailNames, thumbnailName } from './cached-cover.mjs'
import { searchAlbums } from './album-cover-search.mjs'

const data = new URL('../data/', import.meta.url)
const read = async name => JSON.parse(await readFile(new URL(name + '.json', data)))
const output = new URL('music-covers.json', data)
const { plays } = await read('music-plays')
const { albums } = buildLibrary(plays, await read('music-catalog'))
let previous = {}
try { previous = (await read('music-covers')).albums } catch (error) { if (error.code !== 'ENOENT') throw error }
const cached = await cachedThumbnailNames()
const hasImage = src => src && cached.has(thumbnailName(src))
const artwork = {}
const pending = []
const today = new Date().toISOString()
const retryAfter = Date.now() - 30 * 86400000
for (const album of albums.values()) {
  if (hasImage(album.cover)) continue
  const old = previous[album.id]
  if (old && old.source === album.cover && (hasImage(old.cover) || (!old.cover && Date.parse(old.checked) > retryAfter))) {
    artwork[album.id] = old
  } else pending.push(album)
}

const searches = pending.filter(album => album.id.startsWith('name:'))
const get = apiClient()
const matches = new Map()
for (let i = 0; i < searches.length; i += 6) {
  const batch = searches.slice(i, i + 6)
  try {
    const rows = await searchAlbums(batch, get)
    batch.forEach((album, j) => matches.set(album.id, rows[j]))
  } catch (error) {
    console.warn('Could not search this batch of album titles:', error.message)
  }
  if (i % 60 === 0) console.log('Searched MusicBrainz', i + batch.length, '/', searches.length)
}

const front = (entity, id) => 'https://coverartarchive.org/' + entity + '/' + id + '/front-250'
let next = 0, deferred = 0
async function worker() {
  while (next < pending.length) {
    const album = pending[next++]
    if (album.id.startsWith('name:') && !matches.has(album.id)) { deferred++; continue }
    const match = matches.get(album.id)
    const group = match?.group || (!album.id.includes(':') && album.id)
    const releases = [...album.editions.keys()]
    const candidates = new Set([
      album.cover,
      previous[album.id]?.source === album.cover && previous[album.id].cover,
      album.release && front('release', album.release),
      group && front('release-group', group),
      ...releases.map(id => front('release', id)),
      ...(match?.releases || []).map(id => front('release', id)),
    ].filter(Boolean))
    let cover = '', transient = false
    for (const url of candidates) {
      try {
        await cachedCover(url)
        cover = url
        break
      } catch (error) {
        if (error.status !== 404 && error.status !== 410) transient = true
      }
    }
    if (cover === album.cover && cover) continue
    if (!cover && transient) { deferred++; continue }
    artwork[album.id] = { source: album.cover, cover, checked: today, ...(group && { group }) }
  }
}
await Promise.all(Array.from({ length: 3 }, worker))
await saveJson(output, { albums: artwork })
console.log('Supplemental album covers:', Object.values(artwork).filter(row => row.cover).length, '· deferred:', deferred)
