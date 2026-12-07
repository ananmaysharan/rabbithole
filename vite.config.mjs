import { coverThumbnails } from './scripts/cover-thumbnails.mjs'
import { serveReadingArticles } from './reading-article.mjs'
import { serveAlbumTracks } from './album-tracks.mjs'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { dialkit } from 'dialkit/vite'

function serveCredits(server) {
  // Resolve the HTML routes before Vite's extensionless module lookup (home.jsx and feed.jsx).
  server.middlewares.use((request, response, next) => {
    const url = new URL(request.url, 'http://localhost')
    const route = /^\/(home|feed|settings|visual-research)(\/|\.html)?$/.exec(url.pathname)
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
  const { TMDB_API_KEY } = loadEnv(server.config.mode, server.config.envDir, 'TMDB_')
  server.middlewares.use('/api', async (request, response, next) => {
    if (!/^\/(cast|credits)(?:\/|$)/.test(request.url)) return next()
    const match = /^\/(cast|credits)\/(\d+)$/.exec(request.url.split('?')[0])
    if (!match || request.method !== 'GET') {
      response.statusCode = 404
      return response.end()
    }
    try {
      const url = new URL(`https://api.themoviedb.org/3/movie/${match[2]}/credits`)
      url.searchParams.set('api_key', TMDB_API_KEY)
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

// Publish only the fields the visible film library uses.
function publicLibrary() {
  return {
    name: 'public-library', enforce: 'pre',
    apply: (config, env) => env.command === 'build' && config.mode === 'cloudflare',
    transform(source, id) {
      if (id.endsWith('/data/books.json')) return '{"books":[]}'
      if (id.endsWith('/data/letterboxd.json')) {
        const { watched } = JSON.parse(source)
        return JSON.stringify({ watched: watched.map(({ id, title, year, poster, rating, diary }) =>
          ({ id, title, year, poster, rating, diary: diary?.map(({ watched, review, rating, url }) =>
              review && url ? { watched, rating, reviewUrl: url } : { watched }) })) })
      }
    },
  }
}

export default defineConfig({
  build: { rolldownOptions: { input: ['index.html', 'home.html', 'feed.html', 'settings.html', 'visual-research.html'] } },
  plugins: [publicLibrary(), react(), dialkit(), coverThumbnails(), {
    name: 'tmdb-credits',
    configureServer: serveCredits,
    configurePreviewServer: serveCredits,
  }],
})
