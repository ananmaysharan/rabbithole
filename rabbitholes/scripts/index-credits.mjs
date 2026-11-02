import { readFile, writeFile, rename } from 'node:fs/promises'

const libraryFile = new URL('../data/letterboxd.json', import.meta.url)
const indexFile = new URL('../data/watched-people.json', import.meta.url)
const { watched } = JSON.parse(await readFile(libraryFile, 'utf8'))
const filmIds = [...new Set(watched.map(movie => String(movie.id)))]
const byFilm = new Map()
const queue = [...filmIds]

async function readCredits() {
  while (queue.length) {
    const id = queue.shift()
    const url = new URL(`https://api.themoviedb.org/3/movie/${id}/credits`)
    url.searchParams.set('api_key', process.env.TMDB_API_KEY)
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw new Error(`TMDB credits for film ${id}: HTTP ${response.status}`)
    const { cast, crew } = await response.json()
    const directors = crew.filter(({ job }) => job === 'Director' || job === 'Co-Director')
    byFilm.set(id, new Set([...cast, ...directors].map(person => person.id)))
  }
}

await Promise.all(Array.from({ length: 4 }, readCredits))
const filmsByPerson = {}
for (const id of filmIds) {
  for (const personId of byFilm.get(id)) (filmsByPerson[personId] ??= []).push(id)
}
// Only recurring people can lead to another watched film.
const recurring = Object.fromEntries(Object.entries(filmsByPerson).filter(([, films]) => films.length > 1))
const temporary = new URL(indexFile.href + '.' + process.pid)
await writeFile(temporary, JSON.stringify(recurring) + '\n')
await rename(temporary, indexFile)
console.log(`Indexed ${filmIds.length} films and ${Object.keys(recurring).length} recurring people.`)
