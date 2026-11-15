import { apiClient, saveJson } from './music-http.mjs'

const key = process.env.LASTFM_API_KEY?.trim()
const username = process.env.LASTFM_USERNAME?.trim()
if (!key || !username) throw new Error('Set LASTFM_API_KEY and LASTFM_USERNAME in .env.local.')

const get = apiClient()
const to = String(Math.floor(Date.now() / 1000))
const plays = []
let pages = 1
let total = 0
for (let page = 1; page <= pages; page++) {
  const url = new URL('https://ws.audioscrobbler.com/2.0/')
  url.search = new URLSearchParams({
    method: 'user.getRecentTracks', user: username, api_key: key, format: 'json', to, limit: '200', page: String(page),
  })
  const { recenttracks } = await get(url)
  if (Number(recenttracks?.['@attr']?.page) !== page) throw new Error('Incomplete Last.fm response')
  if (page === 1) {
    pages = Number(recenttracks['@attr'].totalPages)
    total = Number(recenttracks['@attr'].total)
  }
  for (const track of recenttracks.track) {
    if (!track.date) continue
    plays.push({
      artist: track.artist['#text'], title: track.name, album: track.album?.['#text'] || '',
      artistId: track.artist.mbid || null, trackId: track.mbid || null, releaseId: track.album?.mbid || null,
      time: Number(track.date.uts),
      cover: track.image?.findLast(image => image['#text']?.startsWith('https://'))?.['#text'] || '',
    })
  }
}
if (plays.length !== total) throw new Error('Last.fm play count changed during import. Retry.')
await saveJson(new URL('../data/music-plays.json', import.meta.url), { username, plays })
console.log('Saved', plays.length, 'original Last.fm plays.')
