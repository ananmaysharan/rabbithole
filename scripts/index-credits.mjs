import { directors } from '../credits.js'
import { watchedFilmIds, writeIndex } from './library.mjs'

const filmIds = await watchedFilmIds()
const byFilm = new Map()
const overviews = {}
const releaseDates = {}
const queue = [...filmIds]

async function readCredits() {
  while (queue.length) {
    const id = queue.shift()
    const url = new URL(`https://api.themoviedb.org/3/movie/${id}`)
    url.searchParams.set('append_to_response', 'credits')
    url.searchParams.set('api_key', process.env.TMDB_API_KEY)
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw new Error(`TMDB credits for film ${id}: HTTP ${response.status}`)
    const { credits: { cast, crew }, overview, release_date } = await response.json()
    if (overview?.trim()) overviews[id] = overview.trim()
    if (release_date) releaseDates[id] = release_date
    byFilm.set(id, new Set([...cast, ...directors(crew)].map(person => person.id)))
  }
}

await Promise.all(Array.from({ length: 4 }, readCredits))
const filmsByPerson = {}
for (const id of filmIds) {
  for (const personId of byFilm.get(id)) (filmsByPerson[personId] ??= []).push(id)
}
// Only recurring people can lead to another watched film.
const recurring = Object.fromEntries(Object.entries(filmsByPerson).filter(([, films]) => films.length > 1))
await writeIndex('watched-people.json', recurring)
await writeIndex('movie-overviews.json', overviews, 2)
await writeIndex('movie-release-dates.json', releaseDates, 2)
console.log(`Indexed ${filmIds.length} films and ${Object.keys(recurring).length} recurring people.`)
