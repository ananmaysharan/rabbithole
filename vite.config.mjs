import { coverThumbnails } from './scripts/cover-thumbnails.mjs'
import { serveApi } from './api.mjs'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const api = server => serveApi(server, { tmdbKey: loadEnv(server.config.mode, server.config.envDir, 'TMDB_').TMDB_API_KEY })

// Publish only the fields the visible film library uses.
function publicLibrary() {
  let mode
  return {
    name: 'public-library', enforce: 'pre',
    apply: (config, env) => env.command === 'build' && ['cloudflare', 'desktop'].includes(config.mode),
    configResolved: config => { mode = config.mode },
    transform(source, id) {
      if (id.endsWith('/data/books.json')) return '{"books":[]}'
      // The desktop app keeps the full film diary; the website trims it.
      if (id.endsWith('/data/letterboxd.json') && mode === 'cloudflare') {
        const { watched } = JSON.parse(source)
        return JSON.stringify({ watched: watched.map(({ id, title, year, poster, rating, diary }) =>
          ({ id, title, year, poster, rating, diary: diary?.map(({ watched, review, rating, url }) =>
              review && url ? { watched, rating, reviewUrl: url } : { watched }) })) })
      }
    },
  }
}

export default defineConfig({
  build: { rolldownOptions: { input: ['index.html', 'home.html', 'feed.html', 'settings.html', 'visual-research.html', 'proposal.html'] } },
  plugins: [publicLibrary(), react(), coverThumbnails(), {
    name: 'api',
    configureServer: api,
    configurePreviewServer: api,
  }],
})
