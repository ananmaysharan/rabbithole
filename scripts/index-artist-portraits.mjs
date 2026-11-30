import { readFile } from 'node:fs/promises'
import { apiClient } from './music-http.mjs'
import { writeIndex } from './library.mjs'

const read = async name => JSON.parse(await readFile(new URL('../data/' + name + '.json', import.meta.url)))
const catalog = await read('music-catalog')
const soundtracks = await read('soundtracks')
const credits = [...Object.values(catalog.releases), ...Object.values(catalog.recordings), ...Object.values(soundtracks.albums)]
const ids = [...new Set(credits.flatMap(item => (item?.artists || []).map(a => a.id)))]
  .filter(id => /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)).sort()
const get = apiClient()
const files = new Map()
for (let i = 0; i < ids.length; i += 100) {
  const values = ids.slice(i, i + 100).map(id => JSON.stringify(id)).join(' ')
  const url = new URL('https://query.wikidata.org/sparql')
  url.search = new URLSearchParams({ format: 'json', query: `SELECT ?id ?file WHERE {
    VALUES ?id { ${values} }
    ?person wdt:P434 ?id ; wdt:P18 ?file .
  } ORDER BY ?id ?file` })
  const { results } = await get(url)
  for (const row of results.bindings) {
    if (!files.has(row.id.value)) files.set(row.id.value, 'File:' + decodeURIComponent(row.file.value.split('/').at(-1)).replaceAll('_', ' '))
  }
}

const names = [...new Set(files.values())]
const photos = new Map()
for (let i = 0; i < names.length; i += 40) {
  const url = new URL('https://commons.wikimedia.org/w/api.php')
  url.search = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo',
    iiprop: 'url', iiurlwidth: '330', redirects: '1', titles: names.slice(i, i + 40).join('|') })
  const { query } = await get(url)
  for (const page of query.pages) {
    const info = page.imageinfo?.[0]
    if (info?.thumburl) photos.set(page.title, { src: info.thumburl, creditUrl: info.descriptionurl })
  }
  for (const alias of [...(query.redirects || []), ...(query.normalized || [])]) {
    if (photos.has(alias.to)) photos.set(alias.from, photos.get(alias.to))
  }
}

const portraits = Object.fromEntries([...files].filter(([, file]) => photos.has(file)).map(([id, file]) => [id, photos.get(file)]))
await writeIndex('music-artist-portraits.json', portraits)
console.log('Indexed portraits for', Object.keys(portraits).length, 'artists')
