import { Buffer } from 'node:buffer'
import Defuddle from 'defuddle'

// Links inside articles arrive as base64url in the path, so the URL survives
// routers and caches that drop query strings. Only public web pages are read.
export function linkFromKey(key) {
  let url
  try { url = new URL(Buffer.from(key, 'base64url').toString('utf8')) } catch { return null }
  const host = url.hostname
  if (!['https:', 'http:'].includes(url.protocol) || url.port || url.username || url.password) return null
  if (!host.includes('.') || /^[\d.]+$|^\[|\.(local|internal|localhost)$/i.test(host)) return null
  url.hash = ''
  return url.href
}

// A bot check (Cloudflare, archive.today, hCaptcha, reCAPTCHA) is not the article. The reader
// never tries to pass one; it treats the page as unreadable and moves on to the next source.
export function isBotCheck(doc) {
  const title = doc.title.trim().toLowerCase()
  if (/^(just a moment|one more step|attention required|security check)/.test(title)) return true
  if (doc.querySelector('#challenge-form, #challenge-running, .cf-turnstile, .g-recaptcha, .h-captcha, iframe[src*="captcha"], script[src*="challenge-platform"]')) return true
  return /complete the security check|verify you are (a )?human|checking your browser/i.test(doc.body?.textContent.slice(0, 4000) || '')
}

// Sites that are apps rather than articles (social, video, music, maps, shops) always open as
// themselves. Checked against the final address, so affiliate redirects count too.
const appSites = /(^|\.)(instagram|facebook|threads|tiktok|twitter|x|bsky|reddit|linkedin|pinterest|snapchat|tumblr|youtube|youtu|vimeo|twitch|spotify|soundcloud|bandcamp|music\.apple|tidal|deezer|amazon|ebay|etsy|google|maps\.apple|apps\.apple|letterboxd|imdb|goodreads|discord|telegram|whatsapp|patreon|linktr)\.[a-z.]+$/i
export function isAppSite(href) {
  const host = URL.parse(href)?.hostname || ''
  return appSites.test(host) || /^(x|t)\.co$/i.test(host)
}

// The reader is only the right call for an article. Ask for positive evidence: the page says
// it is one in its data, or it has real prose without being mostly links. Anything else
// (profiles, shops, tag pages, landing pages, login walls) opens as the site itself.
function pageKind(doc, body, href) {
  if (isAppSite(href)) return 'site'
  const data = [...doc.querySelectorAll('script[type="application/ld+json"]')].map(script => script.textContent).join(' ')
  const declared = /"@type"\s*:\s*\[?\s*"(News|Blog|Report|Scholarly|Opinion|Analysis)?Article"|"@type"\s*:\s*\[?\s*"(BlogPosting|Review|ReportageNewsArticle)"/.test(data)
    || /^article$/i.test(doc.querySelector('meta[property="og:type"]')?.content || '')
  const clean = text => text.replace(/\s+/g, ' ').trim().length
  const words = clean(body.textContent)
  const linked = [...body.querySelectorAll('a')].reduce((sum, link) => sum + clean(link.textContent), 0)
  const linkedHeadlines = body.querySelectorAll(':is(h1, h2, h3, h4) a, a :is(h1, h2, h3, h4)').length
  if (linkedHeadlines >= 3 && !declared) return 'site'
  if (linked > words * (declared ? .7 : .45)) return 'site'
  if (declared) return 'article'
  const prose = [...body.querySelectorAll('p')].filter(p => clean(p.textContent) >= 80).length
  return prose >= 3 && words >= 900 ? 'article' : 'site'
}

// Turn a loaded page into a readable article. Used for pages fetched here and for
// pages rendered in the desktop app's own browser window.
// `trustText` skips the paywall flag in a page's data and goes by the text actually there,
// for archived copies and for pages rendered in a real browser window.
// `live` marks the page itself (not an archive copy): a live page that loads fine but has
// little article text is a site to show as itself, not a failure to chase through archives.
export function readDocument(doc, href, { trustText = false, live = false } = {}) {
  if (isBotCheck(doc)) return {}
  const preview = doc.querySelector('meta[property="og:description"], meta[name="description"]')?.content
  const restricted = [...doc.querySelectorAll('script[type="application/ld+json"]')].some(script =>
    /"isAccessibleForFree"\s*:\s*"?false\b/i.test(script.textContent))
  if (restricted && !trustText) return { preview }
  if (doc.querySelectorAll('*').length > 65000) return live ? { preview, kind: 'site' } : { preview }
  doc.querySelectorAll('[hidden], [aria-hidden="true"]').forEach(node => node.remove())
  const article = new Defuddle(doc, { url: href, useAsync: false }).parse()
  const body = doc.createElement('div')
  body.innerHTML = article.content
  if (body.textContent.trim().length < 180) return live ? { preview, kind: 'site' } : { preview }
  const paragraphs = Array.from(body.querySelectorAll('p'), p => p.textContent.trim().replace(/\s+/g, ' '))
  const lead = paragraphs.find(text => text.length >= 100) || paragraphs.find(Boolean)
  return { html: article.content, title: article.title, site: article.site, byline: article.author, published: article.published || undefined, excerpt: lead || preview, kind: pageKind(doc, body, href) }
}

// `base` reads an archived copy as if it were the original page, so its links point at the real site.
async function readOnce(href, parse, base) {
  const origin = new URL(href)
  let url = origin, status
  const signal = AbortSignal.timeout(14000)
  for (let redirects = 0; redirects <= 4; redirects++) {
    const response = await fetch(url, { redirect: 'manual', signal, headers: {
      Accept: 'text/html,application/xhtml+xml,application/pdf', 'User-Agent': 'RabbitholeArticleReader/1.0'
    } })
    const type = response.headers.get('content-type') || ''
    status = response.status + ' ' + (type.split(';')[0] || 'no type') + (redirects ? ' after ' + redirects + ' redirects' : '')
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      const next = URL.parse(response.headers.get('location') || '', url)
      if (!next || !['https:', 'http:'].includes(next.protocol) || next.port || next.username || next.password ||
          next.hostname.replace(/^www\./, '') !== origin.hostname.replace(/^www\./, '')) { status += ', redirect to another site not followed'; break }
      url = next
      continue
    }
    if (response.ok && type.startsWith('application/pdf')) {
      await response.body?.cancel()
      return { pdf: url.href }
    }
    // An archive serves a real snapshot only after redirecting to it; a direct 200 is its own
    // search, error or bot-check page, never the article.
    if (!response.ok || !/text\/html|application\/xhtml\+xml/i.test(type) || (base && !redirects)) {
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
    const { document: doc, close } = parse(Buffer.concat(chunks), base ? new URL(base) : url, type)
    try {
      if (response.headers.get('cf-mitigated') === 'challenge') return { status: status + ', bot check' }
      return { ...readDocument(doc, base || url.href, { trustText: !!base, live: !base }), status }
    } finally { close?.() }
  }
  return { status }
}

// When a publisher blocks the reader or paywalls the page, read an archived copy instead:
// archive.today first, then the Wayback Machine's raw snapshot.
const archives = [
  ['archive.today via server', href => 'https://archive.ph/newest/' + href],
  ['Wayback via server', href => 'https://web.archive.org/web/2id_/' + href],
]

// Every source tried is recorded, with what it answered, so a failed page can be debugged.
export const outcome = page => page.kind === 'site' ? 'not an article, shown as the site' : page.html ? 'article' : page.pdf ? 'pdf'
  : page.preview ? 'summary only' : page.timedOut ? 'timed out' : 'nothing readable'
export async function readPage(href, parse) {
  const attempts = []
  const attempt = async (source, url, base) => {
    const { status, ...page } = await readOnce(url, parse, base).catch(error => ({ status: String(error) }))
    attempts.push({ source, url, result: outcome(page) + (status ? ' (' + status + ')' : '') })
    return page
  }
  const page = await attempt('server', href)
  if (page.html || page.pdf || page.kind === 'site') return { ...page, attempts }
  for (const [source, archived] of archives) {
    const copy = await attempt(source, archived(href), href)
    if (copy.html && copy.kind !== 'site') return { ...copy, archived: true, url: href, attempts }
  }
  return { ...page, attempts }
}
