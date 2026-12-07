import { readFile } from 'node:fs/promises'
import albumReviews from './data/album-reviews.json' with { type: 'json' }
import { readPage } from './read-publisher.mjs'
import { JSDOM, VirtualConsole } from 'jsdom'

export function serveReadingArticles(server) {
  server.middlewares.use('/api/reading', async (req, res) => {
    const match = /^\/(\d+|album-[a-f\d-]{36})\/(\d+)$/.exec(req.url?.split('?')[0])
    if (!match || req.method !== 'GET') { res.statusCode = 404; return res.end() }
    let articles
    try {
      const file = new URL('./data/reading/' + match[1] + '.json', import.meta.url)
      articles = JSON.parse(await readFile(file, 'utf8'))
    } catch { /* Unknown reading index. */ }
    if (!articles?.length && match[1].startsWith('album-')) articles = albumReviews[match[1].slice(6)]?.articles
    const article = articles?.[Number(match[2])]
    if (!article) { res.statusCode = 404; return res.end() }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    try {
      const page = await readPage(article.url, (bytes, url, contentType) => {
        const dom = new JSDOM(bytes, { url: url.href, contentType, virtualConsole: new VirtualConsole() })
        return { document: dom.window.document, close: () => dom.window.close() }
      })
      res.setHeader('Cache-Control', 'private, max-age=' + (page.html || page.pdf ? 1800 : 60))
      res.end(JSON.stringify(page))
    } catch {
      res.statusCode = 502
      res.end('{}')
    }
  })
}
