import { serveReadingArticles } from './reading-article.mjs'
import { serveAlbumTracks } from './album-tracks.mjs'

// The app's routes and data endpoints, served by Vite in development and by the packaged
// desktop app's own server. Without a TMDB key, cast and person pages just don't load.
export function serveApi(server, { tmdbKey }) {
  // Resolve the HTML routes before Vite's extensionless module lookup (home.jsx and feed.jsx).
  server.middlewares.use((request, response, next) => {
    const url = new URL(request.url, 'http://localhost')
    const route = /^\/(home|feed|settings|visual-research|proposal)(\/|\.html)?$/.exec(url.pathname)
    if (!route) return next()
    if (route[2]) {
      response.writeHead(308, { Location: '/' + route[1] + url.search })
      return response.end()
    }
    request.url = '/' + route[1] + '.html' + url.search
    next()
  })
  serveAlbumTracks(server)
  serveReadingArticles(server)
  // A person's films, newest first, for the "Recommended for you" row on person pages.
  server.middlewares.use('/api/person', async (request, response) => {
    const id = /^\/(\d+)$/.exec(request.url.split('?')[0])?.[1]
    if (!id || request.method !== 'GET') { response.statusCode = 404; return response.end() }
    try {
      const url = new URL(`https://api.themoviedb.org/3/person/${id}/movie_credits`)
      url.searchParams.set('api_key', tmdbKey)
      const result = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (!result.ok) throw new Error()
      const { cast = [], crew = [] } = await result.json()
      const today = new Date().toISOString().slice(0, 10)
      const films = new Map()
      for (const film of [...cast, ...crew]) {
        // Released films with a poster that some audience has rated; skip unknowns and the unreleased.
        if (!film.release_date || film.release_date > today || !film.poster_path || film.vote_count < 5 || films.has(film.id)) continue
        films.set(film.id, { id: film.id, title: film.title, released: film.release_date, poster: film.poster_path })
      }
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.setHeader('Cache-Control', 'private, max-age=86400')
      response.end(JSON.stringify([...films.values()].sort((a, b) => b.released.localeCompare(a.released)).slice(0, 40)))
    } catch {
      response.statusCode = 502
      response.end()
    }
  })
  // A 30-second preview of a song from Apple's public search, for the play buttons on album pages.
  const previews = new Map()
  server.middlewares.use('/api/preview', async (request, response) => {
    const query = new URL(request.url, 'http://local').searchParams
    const artist = query.get('artist') || '', title = query.get('title') || ''
    if (!title || request.method !== 'GET') { response.statusCode = 404; return response.end() }
    const key = (artist + '\n' + title).toLowerCase()
    try {
      if (!previews.has(key)) {
        const url = new URL('https://itunes.apple.com/search')
        url.searchParams.set('term', artist + ' ' + title)
        url.searchParams.set('entity', 'song')
        url.searchParams.set('limit', '5')
        const result = await fetch(url, { signal: AbortSignal.timeout(8000) })
        if (!result.ok) throw new Error()
        const { results = [] } = await result.json()
        const words = text => text.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
        // Prefer the same title by the same artist; otherwise the top result.
        const match = results.find(song => words(song.trackName) === words(title) && words(song.artistName).includes(words(artist).split(' ')[0]))
          || results.find(song => words(song.trackName) === words(title)) || results[0]
        previews.set(key, match?.previewUrl || null)
      }
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.setHeader('Cache-Control', 'private, max-age=86400')
      response.end(JSON.stringify({ url: previews.get(key) }))
    } catch {
      response.statusCode = 502
      response.end()
    }
  })
  server.middlewares.use('/api', async (request, response, next) => {
    if (!/^\/(cast|credits)(?:\/|$)/.test(request.url)) return next()
    const match = /^\/(cast|credits)\/(\d+)$/.exec(request.url.split('?')[0])
    if (!match || request.method !== 'GET') {
      response.statusCode = 404
      return response.end()
    }
    try {
      const url = new URL(`https://api.themoviedb.org/3/movie/${match[2]}/credits`)
      url.searchParams.set('api_key', tmdbKey)
      const result = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (!result.ok) throw new Error()
      const { cast, crew } = await result.json()
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.setHeader('Cache-Control', 'private, max-age=3600')
      const payload = match[1] === 'cast'
        ? [...new Map(cast.map(person => [person.id, person.name])).values()]
        : { cast: cast.map(({ id, name, character, profile_path }) => ({ id, name, character, profile_path })),
            crew: crew.map(({ id, name, job, profile_path }) => ({ id, name, job, profile_path })) }
      response.end(JSON.stringify(payload))
    } catch {
      response.statusCode = 502
      response.end()
    }
  })
}
