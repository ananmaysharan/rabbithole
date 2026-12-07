import { readFile } from 'node:fs/promises'
import { apiClient } from './music-http.mjs'
import { writeIndex } from './library.mjs'

const data = new URL('../data/', import.meta.url)
const catalog = JSON.parse(await readFile(new URL('music-catalog.json', data)))
const soundtracks = JSON.parse(await readFile(new URL('soundtracks.json', data)))
const music = new Set(Object.values(catalog.releases)
  .filter(album => album.type === 'Album' || album.type === 'EP').map(album => album.id))
const ids = [...new Set([...music, ...Object.keys(soundtracks.albums)])].sort()
const get = apiClient()
const descriptions = {}

// P436 identifies the whole album across editions. Require a single Wikidata
// item even if only one of several competing items has an English article.
for (let start = 0; start < ids.length; start += 60) {
  const batch = ids.slice(start, start + 60)
  const wd = new URL('https://query.wikidata.org/sparql')
  wd.search = new URLSearchParams({ format: 'json', query: `SELECT DISTINCT ?id ?item ?article WHERE {
    VALUES ?id { ${batch.map(id => JSON.stringify(id)).join(' ')} }
    ?item wdt:P436 ?id .
    OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }
  }` })
  const { results } = await get(wd)
  const matches = Map.groupBy(results.bindings, row => row.id.value)
  const pages = []
  for (const [id, rows] of matches) {
    if (rows.length !== 1) continue
    const { article, item } = rows[0]
    if (!article?.value.startsWith('https://en.wikipedia.org/wiki/')) continue
    const title = decodeURIComponent(new URL(article.value).pathname.slice('/wiki/'.length)).replaceAll('_', ' ')
    pages.push({ id, title, qid: item.value.split('/').pop() })
  }
  for (let offset = 0; offset < pages.length; offset += 20) {
    const group = pages.slice(offset, offset + 20)
    const wiki = new URL('https://en.wikipedia.org/w/api.php')
    wiki.search = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2',
      prop: 'extracts|pageprops|info', exintro: '1', explaintext: '1', exlimit: 'max',
      ppprop: 'wikibase_item|disambiguation', titles: group.map(page => page.title).join('|') })
    const result = await get(wiki)
    if (result.error || result.continue) throw new Error('Incomplete Wikipedia extract response')
    for (const page of result.query.pages) {
      if (page.missing || page.pageprops?.disambiguation !== undefined) continue
      const intro = page.extract?.trim().split(/\n+/)[0]?.trim()
      if (!intro || !page.lastrevid) continue
      for (const album of group.filter(album => album.qid === page.pageprops?.wikibase_item)) {
        descriptions[album.id] = { text: intro, revision: page.lastrevid }
      }
    }
  }
}
await writeIndex('album-descriptions.json', descriptions, 2)
console.log(`Matched ${[...music].filter(id => descriptions[id]).length}/${music.size} music albums and ${Object.keys(soundtracks.albums).filter(id => descriptions[id]).length}/${Object.keys(soundtracks.albums).length} soundtracks.`)
