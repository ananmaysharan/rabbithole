import { pathToFileURL } from 'node:url'
import { readFile, writeFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import albumReviews from './data/album-reviews.json' with { type: 'json' }
import { linkFromKey, readPage } from './read-publisher.mjs'
import { JSDOM, VirtualConsole } from 'jsdom'

// Keep readable publisher pages locally so repeat visits work during a demo.
const cache = process.env.RABBITHOLE_CACHE ? pathToFileURL(process.env.RABBITHOLE_CACHE + '/reading-cache/')
  : new URL('./data/.reading-cache/defuddle/', import.meta.url)
const pending = new Map()

// Pages that couldn't be read, even from an archive, are retried after ten minutes,
// so preloading doesn't keep asking the archives and get rate-limited.
const unreadable = new Map()

async function cachedPage(href) {
  const failed = unreadable.get(href)
  if (failed && Date.now() - failed.at < 10 * 60 * 1000) return failed.page
  const file = new URL(createHash('sha256').update(href).digest('hex') + '.json', cache)
  let saved
  try {
    saved = JSON.parse(await readFile(file, 'utf8'))
    if (Date.now() - (await stat(file)).mtimeMs < 24 * 60 * 60 * 1000) return saved
  } catch { /* Fetch uncached articles normally. */ }
  const page = await readPage(href, (bytes, url, contentType) => {
    const dom = new JSDOM(bytes, { url: url.href, contentType, virtualConsole: new VirtualConsole() })
    return { document: dom.window.document, close: () => dom.window.close() }
  }).catch(error => { if (saved) return saved; throw error })
  if (!page.html && !page.pdf && !saved) unreadable.set(href, { at: Date.now(), page })
  if (page === saved || !page.html) return saved || page

  const temporary = new URL(file.href + '.' + randomUUID())
  try {
    await mkdir(cache, { recursive: true })
    await writeFile(temporary, JSON.stringify(page))
    await rename(temporary, file)
  } catch { /* A read-only checkout can still serve the article. */ }
  finally { await rm(temporary, { force: true }).catch(() => {}) }
  return page
}

export function serveReadingArticles(server) {
  server.middlewares.use('/api/reading-link', async (req, res) => {
    const url = req.method === 'GET' && linkFromKey(req.url?.split('?')[0].slice(1) || '')
    if (!url) { res.statusCode = 404; return res.end() }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    try {
      if (!pending.has(url)) pending.set(url, cachedPage(url).finally(() => pending.delete(url)))
      const page = await pending.get(url)
      res.setHeader('Cache-Control', 'private, max-age=' + (page.html || page.pdf ? 1800 : 60))
      res.end(JSON.stringify(page))
    } catch {
      res.statusCode = 502
      res.end('{}')
    }
  })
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
      const url = article.url
      if (!pending.has(url)) pending.set(url, cachedPage(url).finally(() => pending.delete(url)))
      const page = await pending.get(url)
      res.setHeader('Cache-Control', 'private, max-age=' + (page.html || page.pdf ? 1800 : 60))
      res.end(JSON.stringify(page))
    } catch {
      res.statusCode = 502
      res.end('{}')
    }
  })
}
