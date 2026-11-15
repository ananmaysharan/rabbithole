import { apiClient } from './music-http.mjs'
import { watchedFilmIds, writeIndex } from './library.mjs'
import { setTimeout as delay } from 'node:timers/promises'

const ids = await watchedFilmIds()
const films = Object.fromEntries(ids.map(id => [id, { wikidataId: null, soundtracks: [] }]))
const albums = {}
const imdbRelationship = '85b0a010-3237-47c7-8476-6fcefd4761af'

const getMusicBrainz = apiClient()

async function getJSON(url, { allowMissing = false } = {}) {
  if (url.hostname === 'musicbrainz.org') {
    try { return await getMusicBrainz(url) } catch (error) {
      if (allowMissing && error.status === 404) return null
      throw error
    }
  }
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'RabbitHoles/0.1 (personal movie library)' },
      signal: AbortSignal.timeout(30000),
    })
    if (allowMissing && response.status === 404) return null
    if (response.ok) return response.json()
    if (attempt >= 3 || ![429, 502, 503, 504].includes(response.status)) {
      throw new Error(`${url.hostname}: HTTP ${response.status}`)
    }
    await delay(Math.max(2 ** (attempt + 1), Number(response.headers.get('Retry-After')) || 0) * 1000)
  }
}

// A film can have several albums, and two sources can identify the same album.
function addMatch(film, releaseGroupId, source) {
  let match = film.soundtracks.find(album => album.releaseGroupId === releaseGroupId)
  if (!match) {
    match = { releaseGroupId, sources: [] }
    film.soundtracks.push(match)
  }
  if (!match.sources.includes(source)) match.sources.push(source)
}

// Wikidata's P4947 identifies the film, P406 its soundtrack and P436 the MusicBrainz group.
for (let start = 0; start < ids.length; start += 60) {
  const values = ids.slice(start, start + 60).map(id => JSON.stringify(id)).join(' ')
  const url = new URL('https://query.wikidata.org/sparql')
  url.search = new URLSearchParams({ format: 'json', query: `SELECT DISTINCT ?id ?film ?album ?group WHERE {
    VALUES ?id { ${values} }
    ?film wdt:P4947 ?id .
    OPTIONAL { ?film wdt:P406 ?album . OPTIONAL { ?album wdt:P436 ?group } }
  } ORDER BY ?id ?film ?album ?group` })
  const { results } = await getJSON(url)
  for (const { id, film, album, group } of results.bindings) {
    const entry = films[id.value]
    const filmId = film.value.split('/').pop()
    if (entry.wikidataId && entry.wikidataId !== filmId) throw new Error('Ambiguous Wikidata film for TMDB ' + id.value)
    entry.wikidataId = filmId
    if (group) addMatch(entry, group.value, album.value)
  }
}

// TMDB supplies the film's IMDb ID even when Wikidata has no soundtrack statement.
if (!process.env.TMDB_API_KEY) throw new Error('TMDB_API_KEY is required to index soundtracks.')
const filmsByImdbUrl = new Map()
for (const id of ids) {
  const url = new URL(`https://api.themoviedb.org/3/movie/${id}/external_ids`)
  url.searchParams.set('api_key', process.env.TMDB_API_KEY)
  const external = await getJSON(url, { allowMissing: true })
  if (!external?.imdb_id) continue
  const resource = `https://www.imdb.com/title/${external.imdb_id}/`
  if (!filmsByImdbUrl.has(resource)) filmsByImdbUrl.set(resource, [])
  filmsByImdbUrl.get(resource).push(films[id])
}

const resources = [...filmsByImdbUrl.keys()]
for (let start = 0; start < resources.length; start += 20) {
  const url = new URL('https://musicbrainz.org/ws/2/url')
  url.search = new URLSearchParams({ fmt: 'json', inc: 'release-group-rels' })
  for (const resource of resources.slice(start, start + 20)) url.searchParams.append('resource', resource)
  const page = await getJSON(url, { allowMissing: true })
  for (const item of page?.urls ?? (page?.resource ? [page] : [])) {
    for (const relation of item.relations) {
      if (relation['type-id'] !== imdbRelationship) continue
      const group = relation.release_group
      for (const film of filmsByImdbUrl.get(item.resource) ?? []) addMatch(film, group.id, item.resource)
    }
  }
}

const groupIds = new Set(Object.values(films).flatMap(film => film.soundtracks.map(match => match.releaseGroupId)))
for (const id of groupIds) {
  const url = new URL('https://musicbrainz.org/ws/2/release-group/' + id)
  url.search = 'inc=releases+artist-credits&fmt=json'
  const group = await getJSON(url, { allowMissing: true })
  if (!group) continue
  const editions = group.releases.sort((a, b) =>
    Number(b.status === 'Official') - Number(a.status === 'Official') ||
    (a.date || '9999').localeCompare(b.date || '9999') || a.id.localeCompare(b.id))
  const artists = group['artist-credit'].map(a => ({ id: a.artist.id, name: a.name, join: a.joinphrase || '' }))
  albums[id] = {
    title: group.title, release: editions[0]?.id || null, artists,
    artist: artists.map(a => a.name + a.join).join(''),
  }
}

await writeIndex('soundtracks.json', { films, albums }, 2)
const matched = Object.values(films).filter(film => film.soundtracks.some(s => albums[s.releaseGroupId]))
console.log(`Indexed soundtrack links for ${matched.length}/${ids.length} watched films.`)
