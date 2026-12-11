import { pathToFileURL } from 'node:url'
import { tracksFromRelease } from './tracks-from-release.mjs'
import { mkdir, readFile } from 'node:fs/promises'
import { apiClient, saveJson } from './scripts/music-http.mjs'

const tracksByRelease = new Map()
const get = apiClient()
// The desktop app keeps tracklists in its own data folder; development keeps them in the repo.
const folder = process.env.RABBITHOLE_CACHE ? pathToFileURL(process.env.RABBITHOLE_CACHE + '/tracklists/')
  : new URL('./data/tracklists/', import.meta.url)
const trackFile = id => new URL(encodeURIComponent(id) + '.json', folder)

export async function loadTracks(id, getRelease = get) {
  const url = new URL('https://musicbrainz.org/ws/2/release/' + id)
  url.search = 'inc=recordings+artist-credits&fmt=json'
  const release = await getRelease(url)
  const tracks = tracksFromRelease(release)
  try {
    await mkdir(folder, { recursive: true })
    await saveJson(trackFile(id), tracks)
  } catch (error) {
    console.warn('Could not save album tracklist:', error.message)
  }
  return tracks
}

export async function cachedTracks(id, getRelease = get) {
  try {
    const tracks = JSON.parse(await readFile(trackFile(id), 'utf8'))
    if (Array.isArray(tracks) && tracks.length && tracks.every(track => track?.title && track.number != null)) return tracks
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not read album tracklist:', error.message)
  }
  return loadTracks(id, getRelease)
}

export function serveAlbumTracks(server) {
  server.middlewares.use('/api/album-tracks', async (req, res) => {
    const id = /^\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(req.url.split('?')[0])?.[1]
    if (!id || req.method !== 'GET') { res.statusCode = 404; return res.end() }
    try {
      if (!tracksByRelease.has(id)) tracksByRelease.set(id, cachedTracks(id).catch(error => { tracksByRelease.delete(id); throw error }))
      const data = await tracksByRelease.get(id)
      res.setHeader('Content-Type', 'application/json')
      res.setHeader('Cache-Control', 'private, max-age=86400')
      res.end(JSON.stringify(data))
    } catch {
      res.statusCode = 502
      res.end()
    }
  })
}
