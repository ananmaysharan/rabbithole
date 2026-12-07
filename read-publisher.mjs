import { Buffer } from 'node:buffer'
import { Readability } from '@mozilla/readability'

export async function readPage(href, parse) {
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
    const { document: doc, close } = parse(Buffer.concat(chunks), url, type)
    try {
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
    } finally { close?.() }
  }
  return {}
}
