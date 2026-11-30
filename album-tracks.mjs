import { mkdir, readFile } from 'node:fs/promises'
import { apiClient, saveJson } from './scripts/music-http.mjs'

const tracksByRelease = new Map()
const get = apiClient()
const folder = new URL('./data/tracklists/', import.meta.url)
const trackFile = id => new URL(encodeURIComponent(id) + '.json', folder)

export async function loadTracks(id) {
  const url = new URL('https://musicbrainz.org/ws/2/release/' + id)
  url.search = 'inc=recordings+artist-credits&fmt=json'
  const release = await get(url)
  const tracks = release.media.toSorted((a, b) => a.position - b.position).flatMap(medium => {
    const entries = [...(medium.pregap ? [medium.pregap] : []), ...medium.tracks, ...(medium['data-tracks'] || [])]
    return entries.toSorted((a, b) => a.position - b.position).map(t => {
      const credits = t['artist-credit'] || t.recording?.['artist-credit'] || release['artist-credit']
      return {
        number: release.media.length > 1 ? medium.position + '.' + t.number : t.number,
        title: t.title || t.recording?.title, mbid: t.recording?.id, recordingTitle: t.recording?.title,
        recordingArtist: t.recording?.['artist-credit']?.map(a => a.name + (a.joinphrase || '')).join(''),
        artists: credits.map(a => ({ id: a.artist.id, name: a.name, join: a.joinphrase || '' })),
        artist: credits.map(a => a.name + (a.joinphrase || '')).join(''),
      }
    })
  })
  if (!tracks.length) throw new Error('Missing tracklist')
  try {
    await mkdir(folder, { recursive: true })
    await saveJson(trackFile(id), tracks)
  } catch (error) {
    console.warn('Could not save album tracklist:', error.message)
  }
  return tracks
}

async function cachedTracks(id) {
  try {
    const tracks = JSON.parse(await readFile(trackFile(id), 'utf8'))
    if (Array.isArray(tracks) && tracks.length && tracks.every(track => track?.title && track.number != null)) return tracks
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not read album tracklist:', error.message)
  }
  return loadTracks(id)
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
