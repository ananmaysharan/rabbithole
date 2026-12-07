import { readFile } from 'node:fs/promises'
import { albumListens, buildLibrary, fullAlbumCount, heardFullEdition, descriptionKey, recordingIdsByTitle } from '../music-library.js'
import { cachedTracks } from '../album-tracks.mjs'
import { apiClient, saveJson } from './music-http.mjs'

const folder = new URL('../data/', import.meta.url)
const file = new URL('music-album-tracks.json', folder)
const read = async name => JSON.parse(await readFile(new URL(name, folder), 'utf8'))
const history = await read('music-plays.json')
const catalog = await read('music-catalog.json')
let saved = {}
try { saved = await read('music-suggestions.json') } catch (error) {
  if (error.code !== 'ENOENT') throw error
}
const suggestions = new Map((saved.songs || []).map(row => [descriptionKey(row), row.suggestion]))
const library = buildLibrary(history.plays, catalog, suggestions, saved.albumTitles)
let editions = {}
try { editions = await read('music-album-tracks.json') } catch (error) {
  if (error.code !== 'ENOENT') throw error
}

async function indexTracklist(id) {
  try {
    const tracks = await cachedTracks(id)
    editions[id] = { length: tracks.length, recordings: tracks.map(track => track.mbid || null),
      recordingIdsByTitle: recordingIdsByTitle(tracks) }
  } catch (error) {
    if (error.status !== 404) throw error
  }
}

// Older suggestion files only saved the unique title, so recover its recording
// from that exact edition before pooling listens across editions of the album.
const titleEditions = new Set()
for (const song of library.songs.values()) {
  for (const entry of song.entries) {
    if (entry.releaseId && entry.groupId && !song.id && !entry.suggestedRecordingId && entry.hasSuggestion) titleEditions.add(entry.releaseId)
  }
}
for (const id of titleEditions) {
  if (!editions[id]?.recordingIdsByTitle) await indexTracklist(id)
}
const listens = albumListens(library, editions)

// One batch of release lengths can rule out many incomplete albums before
// looking up full tracklists. Length alone can never qualify an album.
const unknown = [...library.albums.values()].flatMap(album => [...album.editions.keys()])
  .filter(id => listens.has(catalog.releases[id]?.id) && !editions[id])
const get = apiClient()
for (let i = 0; i < unknown.length; i += 40) {
  const ids = unknown.slice(i, i + 40)
  const url = new URL('https://musicbrainz.org/ws/2/release')
  url.search = new URLSearchParams({ fmt: 'json', limit: '100', query: 'reid:(' + ids.join(' OR ') + ')' })
  const { releases } = await get(url)
  for (const row of releases) {
    if (ids.includes(row.id) && Number.isInteger(row['track-count'])) editions[row.id] = { length: row['track-count'] }
  }
  await saveJson(file, editions)
}

for (const album of library.albums.values()) {
  const plays = listens.get(album.id)
  if (!plays) continue
  const total = [...plays.values()].reduce((sum, n) => sum + n, 0)
  for (const id of album.editions.keys()) {
    if (editions[id]?.length > total) continue
    if (!editions[id]?.recordings) await indexTracklist(id)
    if (heardFullEdition(editions[id]?.recordings, plays)) break
  }
}
await saveJson(file, editions)
console.log('Albums and EPs heard in full:', fullAlbumCount(library, editions))
