import { readdir, readFile } from 'node:fs/promises'
import { apiClient } from './music-http.mjs'
import { writeIndex } from './library.mjs'

const read = async name => JSON.parse(await readFile(new URL('../data/' + name + '.json', import.meta.url)))
const catalog = await read('music-catalog')
const soundtracks = await read('soundtracks')
const credits = [...Object.values(catalog.releases), ...Object.values(catalog.recordings), ...Object.values(soundtracks.albums)]
const tracklists = new URL('../data/tracklists/', import.meta.url)
const namesOnDisk = await readdir(tracklists).catch(error => {
  if (error.code === 'ENOENT') return []
  throw error
})
for (const file of namesOnDisk.filter(name => name.endsWith('.json'))) {
  credits.push(...JSON.parse(await readFile(new URL(file, tracklists))))
}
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
// MusicBrainz also links artists to their streaming profiles. These supply a
// portrait for credited guests who do not have a Wikimedia Commons image.
const missing = ids.filter(id => !portraits[id])
for (let i = 0; i < missing.length; i += 50) {
  const url = new URL('https://api.listenbrainz.org/1/metadata/artist/')
  url.search = new URLSearchParams({ artist_mbids: missing.slice(i, i + 50).join(','), inc: 'artist' })
  for (const artist of await get(url)) {
    const link = Object.values(artist.rels || {}).find(value => /^https:\/\/(?:www\.)?deezer\.com\/artist\/\d+\/?$/.test(value))
    if (!link) continue
    const id = new URL(link).pathname.split('/').filter(Boolean).at(-1)
    portraits[artist.artist_mbid] = { src: 'https://api.deezer.com/artist/' + id + '/image?size=big', creditUrl: link }
  }
}
await writeIndex('music-artist-portraits.json', portraits)
console.log('Indexed portraits for', Object.keys(portraits).length, 'artists')
