// Only URLs and albums in this build can be requested through the public API.
import { mkdir, readFile, writeFile, copyFile, readdir } from 'node:fs/promises'
const data = new URL('../data/', import.meta.url)
async function load(name, fallback) {
  try { return JSON.parse(await readFile(new URL(name + '.json', data), 'utf8')) }
  catch (err) { if (err.code === 'ENOENT' && fallback !== undefined) return fallback; throw err }
}
const { watched } = await load('letterboxd')
const films = {}
for (const { id } of watched) films[id] = (await load('reading/' + id, [])).map(article => article.url)
const albumReading = Object.fromEntries(Object.entries(await load('album-reviews', {}))
  .map(([id, entry]) => ['album-' + id, entry.articles.map(article => article.url)]))
for (const name of await readdir(new URL('reading/', data))) {
  if (!/^album-[a-f\d-]{36}\.json$/.test(name)) continue
  const id = name.slice(0, -5)
  const curated = await load('reading/' + id)
  if (curated.length) albumReading[id] = curated.map(article => article.url)
}
const catalog = await load('music-catalog', { releases: {} })
const soundtracks = await load('soundtracks')
const releases = [...new Set([...Object.keys(catalog.releases), ...Object.values(soundtracks.albums).map(a => a.release)].filter(Boolean))]
await writeFile(new URL('../worker/library.generated.json', import.meta.url), JSON.stringify({ films, albumReading, releases }))
const from = new URL('tracklists/', data)
const to = new URL('../dist/library/tracklists/', import.meta.url)
await mkdir(to, { recursive: true })
const files = await readdir(from).catch(error => { if (error.code === 'ENOENT') return []; throw error })
for (const file of files) {
  if (releases.includes(file.replace(/\.json$/, ''))) await copyFile(new URL(file, from), new URL(file, to))
}
