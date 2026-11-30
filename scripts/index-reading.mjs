import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { directors } from '../credits.js'
import { writeIndex } from './library.mjs'

const data = new URL('../data/', import.meta.url)
const { watched } = JSON.parse(await readFile(new URL('letterboxd.json', data), 'utf8'))
const ids = new Set(process.argv.slice(2))
for (const id of ids) {
  if (!watched.some(movie => String(movie.id) === id)) throw new Error('Unknown watched movie ID: ' + id)
}

async function filmIdentity(movie) {
  const identity = { title: movie.title, year: movie.year }
  if (!process.env.TMDB_API_KEY) return identity
  const url = new URL('https://api.themoviedb.org/3/movie/' + movie.id + '/credits')
  url.searchParams.set('api_key', process.env.TMDB_API_KEY)
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error('TMDB credits returned HTTP ' + response.status)
  return { ...identity, directors: directors((await response.json()).crew).map(person => person.name) }
}

const fields = ['title', 'url', 'publisher', 'description']
const format = {
  type: 'json_schema', name: 'reading', strict: true,
  schema: {
    type: 'object', additionalProperties: false, required: ['articles'],
    properties: { articles: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: fields,
      properties: Object.fromEntries(fields.map(key => [key, { type: 'string' }]))
    } } }
  }
}

async function findReading(film) {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST', signal: AbortSignal.timeout(180000),
    headers: { Authorization: 'Bearer ' + process.env.OPENAI_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-6.2-sol', store: false, tools: [{ type: 'web_search' }], tool_choice: 'required',
      include: ['web_search_call.action.sources'], text: { format },
      instructions: 'Choose further reading for someone who just watched this film. Search broadly for substantial interviews, profiles, criticism, oral histories or reporting with a documented connection. Follow a promising citation and check the publisher page. Return up to three distinct articles, fewer or zero if evidence is thin. Skip listings, plot summaries and routine announcements. Use exact article titles, publisher names and direct URLs found in your search. Describe what each adds in one concrete plain-text sentence. Put the source link in the url field.',
      input: JSON.stringify(film)
    })
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error('OpenAI HTTP ' + response.status + ' (' + (error.error?.code || 'request failed') + ')')
  }
  const result = await response.json()
  if (result.status !== 'completed') throw new Error('Search did not complete')
  const sources = new Set()
  const normalize = value => {
    const url = new URL(value)
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid article URL')
    url.hash = ''
    for (const key of [...url.searchParams.keys()]) if (key.startsWith('utm_')) url.searchParams.delete(key)
    return url.href.replace(/\/$/, '')
  }
  let output = ''
  for (const item of result.output) {
    if (item.type === 'web_search_call') {
      for (const source of item.action?.sources || []) if (source.url) sources.add(normalize(source.url))
      if (item.action?.url) sources.add(normalize(item.action.url))
    }
    for (const part of item.content || []) {
      if (part.type === 'output_text') output += part.text
      for (const citation of part.annotations || []) if (citation.url) sources.add(normalize(citation.url))
    }
  }
  const { articles } = JSON.parse(output)
  const seen = new Set()
  return articles.slice(0, 3).filter(article => {
    const url = normalize(article.url)
    if (!sources.has(url)) {
      console.warn('Skipping article without a matching search source:', url)
      return false
    }
    // The linked title already cites the publisher. Omit a repeated link in the blurb.
    article.description = article.description.replace(/\s*\(\[[^\]]+\]\((https?:\/\/[^\s]+?)\)\)\s*$/, (suffix, link) =>
      normalize(link) === url ? '' : suffix)
    if (seen.has(url)) return false
    seen.add(url)
    return true
  })
}

for (const movie of watched) {
  if (ids.size && !ids.has(String(movie.id))) continue
  const filename = 'reading/' + movie.id + '.json'
  if (existsSync(new URL(filename, data))) continue
  if (!process.env.OPENAI_API_KEY) throw new Error('Set OPENAI_API_KEY in .env.local to index new films.')
  const articles = await findReading(await filmIdentity(movie))
  await writeIndex(filename, articles, 2)
  console.log(movie.title + ' — ' + articles.length + ' articles')
}
