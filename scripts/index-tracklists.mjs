import { readFile } from 'node:fs/promises'
import { cachedTracks } from '../album-tracks.mjs'
import { apiClient } from './music-http.mjs'
import { applyAlbumCovers, buildLibrary } from '../music-library.js'
import { cachedThumbnailNames, thumbnailName } from './cached-cover.mjs'

const read = async (name, fallback) => {
  try { return JSON.parse(await readFile(new URL('../data/' + name + '.json', import.meta.url))) }
  catch (error) { if (error.code === 'ENOENT' && fallback) return fallback; throw error }
}
const catalog = await read('music-catalog', { releases: {}, recordings: {} })
const library = buildLibrary((await read('music-plays', { plays: [] })).plays, catalog)
applyAlbumCovers(library, (await read('music-covers', {})).albums)
const artwork = await cachedThumbnailNames()
const albums = [...library.albums.values()].filter(album => album.cover && artwork.has(thumbnailName(album.cover)))
  .sort((a, b) => b.recent - a.recent)
const soundtracks = Object.values((await read('soundtracks')).albums)
const releases = new Set([...albums, ...soundtracks].map(album => album.release).filter(Boolean))
let ready = 0, missing = 0
const remaining = releases.values()
async function indexEditions() {
  const get = apiClient()
  for (const id of remaining) {
    try { await cachedTracks(id, get); ready++ }
    catch (error) {
      if (error.status !== 404) throw error
      missing++
    }
    if ((ready + missing) % 100 === 0) console.log('Checked editions:', ready + missing, '/', releases.size)
  }
}
// Slow responses can overlap. Both readers reserve requests against the same
// per-host rate limit as the importer and the live tracklist endpoint.
await Promise.all([indexEditions(), indexEditions()])
console.log('Tracklists ready:', ready, '· editions unavailable:', missing)
