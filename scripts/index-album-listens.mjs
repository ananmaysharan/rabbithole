import { readFile } from 'node:fs/promises'
import { albumListens, buildLibrary, fullAlbumCount, heardFullEdition } from '../music-library.js'
import { loadTracks } from '../album-tracks.mjs'
import { apiClient, saveJson } from './music-http.mjs'

const folder = new URL('../data/', import.meta.url)
const file = new URL('music-album-tracks.json', folder)
const read = async name => JSON.parse(await readFile(new URL(name, folder), 'utf8'))
const history = await read('music-plays.json')
const catalog = await read('music-catalog.json')
const library = buildLibrary(history.plays, catalog, new Map())
const listens = albumListens(library)
let editions = {}
try { editions = await read('music-album-tracks.json') } catch (error) {
  if (error.code !== 'ENOENT') throw error
}

// One batch of release lengths can rule out many incomplete albums before
// looking up full tracklists. Length alone can never qualify an album.
const unknown = [...library.albums.values()].flatMap(album => [...album.editions.keys()])
  .filter(id => listens.has(catalog.releases[id].id) && !editions[id])
const get = apiClient()
for (let i = 0; i < unknown.length; i += 40) {
  const ids = unknown.slice(i, i + 40)
  const url = new URL('https://musicbrainz.org/ws/2/release')
  url.search = new URLSearchParams({ fmt: 'json', limit: '100', query: 'reid:(' + ids.join(' OR ') + ')' })
  const { releases } = await get(url)
  for (const row of releases) {
    if (ids.includes(row.id) && Number.isInteger(row['track-count'])) editions[row.id] = { length: row['track-count'] }
  }
}

for (const album of library.albums.values()) {
  const plays = listens.get(album.id)
  if (!plays) continue
  const total = [...plays.values()].reduce((sum, n) => sum + n, 0)
  for (const id of album.editions.keys()) {
    let edition = editions[id]
    if (edition?.length > total) continue
    if (!edition?.recordings) {
      try {
        const tracks = await loadTracks(id)
        edition = editions[id] = { length: tracks.length, recordings: tracks.map(track => track.mbid || null) }
      } catch (error) {
        if (error.status === 404) continue
        throw error
      }
    }
    if (heardFullEdition(edition.recordings, plays)) break
  }
}
await saveJson(file, editions)
console.log('Albums and EPs heard in full:', fullAlbumCount(library, editions))
