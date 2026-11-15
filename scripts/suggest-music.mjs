import { readFile } from 'node:fs/promises'
import { apiClient, saveJson } from './music-http.mjs'
import { loadTracks } from '../album-tracks.mjs'
import { descriptionKey } from '../music-library.js'

const folder = new URL('../data/', import.meta.url)
const file = new URL('music-suggestions.json', folder)
const { plays } = JSON.parse(await readFile(new URL('music-plays.json', folder)))
const { recordings, releases } = JSON.parse(await readFile(new URL('music-catalog.json', folder)))
let songs = []
let albumTitles = {}
try {
  const saved = JSON.parse(await readFile(file))
  albumTitles = saved.albumTitles || {}
  songs = saved.songs.map(row => ({ ...row, checkedAt: row.checkedAt || saved.checkedAt }))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
const known = new Map(songs.map(row => [descriptionKey(row), row]))
const pending = new Map()
const retryAfter = new Date(Date.now() - 30 * 86400000).toISOString()
for (const play of plays) {
  const key = descriptionKey(play)
  const previous = known.get(key)
  if (!recordings[play.trackId] && !previous?.suggestion && !(previous?.checkedAt >= retryAfter) && play.artist && play.title &&
      [...(play.artist + play.title + play.album)].length <= 250) {
    const { artist, title, album } = play
    pending.set(key, { artist, title, album })
  }
}
const token = process.env.LISTENBRAINZ_TOKEN?.trim()
if (!token && pending.size) {
  console.log('Set LISTENBRAINZ_TOKEN to look up suggestions for the remaining songs.')
  pending.clear()
}
const request = apiClient({ Authorization: 'Token ' + token })
const url = new URL('https://api.listenbrainz.org/1/metadata/lookup/')
const todo = [...pending.values()]
function fields(row) {
  return { artist_name: row.artist, recording_name: row.title, ...(row.album && { release_name: row.album }) }
}
function candidate(hit) {
  if (!hit.recording_mbid) return null
  if (!hit.recording_name || !hit.artist_credit_name) throw new Error('Incomplete ListenBrainz match')
  return { artist: hit.artist_credit_name, title: hit.recording_name, recordingMbid: hit.recording_mbid,
    album: hit.release_name, releaseMbid: hit.release_mbid }
}
for (let i = 0; i < todo.length; i += 50) {
  const rows = todo.slice(i, i + 50)
  const hits = await request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recordings: rows.map(fields) }) })
  if (hits.length !== rows.length || new Set(hits.map(hit => hit.index)).size !== rows.length) {
    throw new Error('Incomplete ListenBrainz batch')
  }
  for (const hit of hits) {
    const row = rows[hit.index]
    if (!row || hit.artist_name_arg !== row.artist || hit.recording_name_arg !== row.title ||
        (hit.release_name_arg || '') !== row.album) throw new Error('ListenBrainz input mismatch')
    let suggestion = candidate(hit)
    let method = 'batch'
    if (!suggestion) {
      const single = new URL(url)
      single.search = new URLSearchParams(fields(row))
      suggestion = candidate(await request(single))
      method = suggestion ? 'single' : null
    }
    known.set(descriptionKey(row), { ...row, suggestion, method, checkedAt: new Date().toISOString() })
  }
  await saveSuggestions()
  console.log('Checked suggestions', i + rows.length, '/', todo.length)
}

// A verified album can supply a suggestion even when ListenBrainz has none.
function saveSuggestions() {
  return saveJson(file, { checkedAt: new Date().toISOString(), source: 'ListenBrainz metadata lookup',
    songs: [...known.values()], albumTitles })
}
for (const play of plays) {
  if (recordings[play.trackId] || known.get(descriptionKey(play))?.suggestion || !releases[play.releaseId] || albumTitles[play.releaseId]) continue
  const titles = new Map()
  for (const track of await loadTracks(play.releaseId)) {
    if (!track.title || !track.mbid) continue
    const name = track.title.trim().normalize('NFC').toLowerCase()
    if (!titles.has(name)) titles.set(name, new Set())
    titles.get(name).add(track.mbid)
  }
  albumTitles[play.releaseId] = [...titles].filter(([, ids]) => ids.size === 1).map(([title]) => title)
  await saveSuggestions()
}
