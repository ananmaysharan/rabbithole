import { readFile } from 'node:fs/promises'
import { apiClient, saveJson } from './music-http.mjs'

const data = new URL('../data/', import.meta.url)
const articles = JSON.parse(await readFile(new URL('wikipedia.json', data)))
const get = apiClient()
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' })
const feed = {}
for (const [movieId, article] of Object.entries(articles)) {
  const url = new URL('https://en.wikipedia.org/w/api.php')
  url.search = new URLSearchParams({
    action: 'query', format: 'json', formatversion: 2, redirects: 1, prop: 'extracts|info',
    explaintext: 1, exsectionformat: 'wiki', titles: decodeURIComponent(new URL(article).pathname.slice(6)),
  })
  const { query } = await get(url)
  const page = query?.pages?.[0]
  if (!page?.extract || !page.lastrevid) continue
  let section = ''
  const headings = []
  const passages = []
  for (const line of page.extract.split('\n').map(line => line.trim())) {
    const heading = /^(={2,6})\s*(.+?)\s*\1$/.exec(line)
    if (heading) {
      headings.length = heading[1].length - 2
      headings.push(heading[2])
      section = heading[2]
      continue
    }
    if (headings.some(h => /^(plot(?: summary| synopsis|line)?|synopsis|premise|story(?:line| summary)?|references|notes|external links|further reading|see also|citations|sources|cast|voice cast|track listing|accolades|bibliography|footnotes)$/i.test(h))) continue
    if (line.length < 75 || !/[.!?”"]$/.test(line)) continue
    let text = ''
    for (const { segment } of sentences.segment(line)) {
      if (text.length + segment.length > 460) break
      text += segment
    }
    text = text.trim()
    if (text.length >= 75 && /[.!?][”"’']?$/.test(text)) passages.push({ section, text })
  }
  if (passages.length) feed[movieId] = { revision: page.lastrevid, passages }
}
await saveJson(new URL('feed-passages.json', data), feed)
console.log(Object.keys(feed).length, 'articles;', Object.values(feed).reduce((n, item) => n + item.passages.length, 0), 'passages')
