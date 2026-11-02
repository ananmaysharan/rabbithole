import { readFile, writeFile, rename } from 'node:fs/promises'

const data = new URL('../data/', import.meta.url)
const { watched } = JSON.parse(await readFile(new URL('letterboxd.json', data), 'utf8'))
const ids = [...new Set(watched.map(movie => String(movie.id)))]
const articles = {}
for (let start = 0; start < ids.length; start += 100) {
  const values = ids.slice(start, start + 100).map(id => JSON.stringify(id)).join(' ')
  const query = `SELECT DISTINCT ?id ?article WHERE {
    VALUES ?id { ${values} }
    ?film wdt:P4947 ?id .
    ?article schema:about ?film ; schema:isPartOf <https://en.wikipedia.org/> .
  }`
  const url = new URL('https://query.wikidata.org/sparql')
  url.search = new URLSearchParams({ query, format: 'json' })
  const response = await fetch(url, {
    headers: { 'User-Agent': 'RabbitHoles/0.1 (personal movie library)' },
    signal: AbortSignal.timeout(30000),
  })
  if (!response.ok) throw new Error(`Wikipedia lookup failed: HTTP ${response.status}`)
  const { results } = await response.json()
  const matches = new Map()
  for (const { id, article } of results.bindings) {
    if (!matches.has(id.value)) matches.set(id.value, new Set())
    matches.get(id.value).add(article.value)
  }
  for (const [id, urls] of matches) {
    const [article] = urls
    if (urls.size === 1 && article.startsWith('https://en.wikipedia.org/wiki/')) articles[id] = article
  }
}
const temp = new URL(`wikipedia.json.${process.pid}`, data)
await writeFile(temp, JSON.stringify(articles, null, 2) + '\n')
await rename(temp, new URL('wikipedia.json', data))
console.log(`Matched ${Object.keys(articles).length} of ${ids.length} watched movies.`)
