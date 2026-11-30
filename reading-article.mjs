import { readFile } from 'node:fs/promises'
import { Readability } from '@mozilla/readability'
import { JSDOM, VirtualConsole } from 'jsdom'

async function readPage(href) {
  const origin = new URL(href)
  let url = origin
  const signal = AbortSignal.timeout(14000)
  for (let redirects = 0; redirects <= 4; redirects++) {
    const response = await fetch(url, { redirect: 'manual', signal, headers: {
      Accept: 'text/html,application/xhtml+xml,application/pdf', 'User-Agent': 'RabbitholeArticleReader/1.0'
    } })
    const type = response.headers.get('content-type') || ''
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      const next = URL.parse(response.headers.get('location') || '', url)
      if (!next || !['https:', 'http:'].includes(next.protocol) || next.port || next.username || next.password ||
          next.hostname.replace(/^www\./, '') !== origin.hostname.replace(/^www\./, '')) break
      url = next
      continue
    }
    if (response.ok && type.startsWith('application/pdf')) {
      await response.body?.cancel()
      return { pdf: url.href }
    }
    if (!response.ok || !/text\/html|application\/xhtml\+xml/i.test(type)) {
      await response.body?.cancel()
      break
    }
    const chunks = []
    let bytes = 0
    for await (const chunk of response.body) {
      bytes += chunk.length
      if (bytes > 6_000_000) throw new Error('Page too large')
      chunks.push(chunk)
    }
    const dom = new JSDOM(Buffer.concat(chunks), { url: url.href, contentType: type, virtualConsole: new VirtualConsole() })
    try {
      const doc = dom.window.document
      const preview = doc.querySelector('meta[property="og:description"], meta[name="description"]')?.content
      const restricted = [...doc.querySelectorAll('script[type="application/ld+json"]')].some(script =>
        /"isAccessibleForFree"\s*:\s*"?false\b/i.test(script.textContent))
      if (restricted) return { preview }
      doc.querySelectorAll('[hidden], [aria-hidden="true"]').forEach(node => node.remove())
      const parsed = new Readability(doc, { maxElemsToParse: 65000, serializer: element => element }).parse()
      if (!parsed?.content || parsed.length < 180) return { preview }
      const paragraphs = Array.from(parsed.content.querySelectorAll('p'), p => p.textContent.trim().replace(/\s+/g, ' '))
      const lead = paragraphs.find(text => text.length >= 100) || paragraphs.find(Boolean)
      return { html: parsed.content.innerHTML, byline: parsed.byline, excerpt: lead || preview }
    } finally { dom.window.close() }
  }
  return {}
}

export function serveReadingArticles(server) {
  server.middlewares.use('/api/reading', async (req, res) => {
    const match = /^\/(\d+)\/(\d+)$/.exec(req.url?.split('?')[0])
    if (!match || req.method !== 'GET') { res.statusCode = 404; return res.end() }
    let article
    try {
      const file = new URL('./data/reading/' + match[1] + '.json', import.meta.url)
      article = JSON.parse(await readFile(file, 'utf8'))[Number(match[2])]
    } catch { /* Unknown film. */ }
    if (!article) { res.statusCode = 404; return res.end() }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    try {
      const page = await readPage(article.url)
      res.setHeader('Cache-Control', 'private, max-age=' + (page.html || page.pdf ? 1800 : 60))
      res.end(JSON.stringify(page))
    } catch {
      res.statusCode = 502
      res.end('{}')
    }
  })
}
