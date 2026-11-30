import { readFile } from 'node:fs/promises'
import { apiClient, saveJson } from './music-http.mjs'
import { bookbrainzClient, isbn13 } from './bookbrainz.mjs'
import { openLibraryClient } from './openlibrary.mjs'

const token = process.env.HARDCOVER_API_KEY?.trim().replace(/^Bearer\s+/i, '')
if (!token) throw new Error('Set HARDCOVER_API_KEY in .env.local.')
const hardcover = apiClient({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' })
const folder = new URL('../data/', import.meta.url)
const query = `query Library($after: Int!) {
  me {
    id username
    user_books_aggregate { aggregate { count } }
    user_books(limit: 100, order_by: {id: asc}, where: {id: {_gt: $after}}) {
      id status_id rating last_read_date first_started_reading_date
      user_book_status { status }
      edition { id isbn_10 isbn_13 }
      book { id title slug release_year description cached_image cached_contributors }
    }
  }
}`
const rows = []
let account
let total
let after = 0
for (;;) {
  const response = await hardcover(new URL('https://api.hardcover.app/v1/graphql'), {
    method: 'POST', body: JSON.stringify({ query, variables: { after } }),
  })
  if (response.errors?.length) throw new Error('Hardcover: ' + response.errors.map(error => error.message).join('; '))
  const user = response.data?.me?.[0]
  if (!user || !Array.isArray(user.user_books)) throw new Error('Missing Hardcover library')
  if (!account) {
    account = { id: user.id, username: user.username }
    total = user.user_books_aggregate.aggregate.count
  }
  if (account.id !== user.id || total !== user.user_books_aggregate.aggregate.count) {
    throw new Error('Hardcover library changed during import. Retry.')
  }
  if (!user.user_books.length) break
  for (const row of user.user_books) {
    if (row.id <= after) throw new Error('Hardcover pagination did not advance')
    after = row.id
    rows.push(row)
  }
  if (rows.length >= total) break
}
if (rows.length !== total) throw new Error('Incomplete Hardcover library. Previous import kept.')

const cacheFile = new URL('bookbrainz-cache.json', folder)
let cache = {}
try { cache = JSON.parse(await readFile(cacheFile, 'utf8')) } catch (error) {
  if (error.code !== 'ENOENT') throw error
}
const matchEdition = bookbrainzClient(apiClient())
const openLibraryFile = new URL('openlibrary-cache.json', folder)
let openLibraryCache = {}
try { openLibraryCache = JSON.parse(await readFile(openLibraryFile, 'utf8')) } catch (error) {
  if (error.code !== 'ENOENT') throw error
}
const matchOpenLibrary = openLibraryClient(apiClient())
const books = []
for (const row of rows) {
  if (row.status_id === 6) continue // Hardcover's Ignored shelf is not part of the library.
  const book = row.book
  const isbn = isbn13(row.edition?.isbn_13) || isbn13(row.edition?.isbn_10)
  let match = { status: 'no-isbn' }
  if (isbn) {
    const cached = cache[isbn]
    if (cached && Date.now() - cached.checkedAt < 30 * 86400000) match = cached.match
    else {
      try {
        match = await matchEdition(isbn)
        cache[isbn] = { checkedAt: Date.now(), match }
        await saveJson(cacheFile, cache)
      } catch (error) {
        // A service failure is not evidence that the book is absent.
        console.warn('BookBrainz lookup unavailable for Hardcover book', book.id, error.message)
        match = cached?.match || { status: 'unavailable', isbn }
      }
    }
  }
  let openlibrary = null
  if (isbn && match.status !== 'matched') {
    const cached = openLibraryCache[isbn]
    if (cached && Date.now() - cached.checkedAt < 30 * 86400000) openlibrary = cached.match
    else {
      try {
        openlibrary = await matchOpenLibrary(isbn)
        openLibraryCache[isbn] = { checkedAt: Date.now(), match: openlibrary }
        await saveJson(openLibraryFile, openLibraryCache)
      } catch (error) {
        console.warn('Open Library lookup unavailable for Hardcover book', book.id, error.message)
        openlibrary = cached?.match || { status: 'unavailable', isbn }
      }
    }
  }
  books.push({
    id: book.id, title: book.title, slug: book.slug, year: book.release_year,
    description: book.description || '', cover: book.cached_image?.url || '',
    authors: (book.cached_contributors || []).filter(c => c.contribution === 'Author' || c.contributor_role_name === 'Author' || c.primary)
      .map(c => ({ id: c.author.id, name: c.author.name })),
    status: row.user_book_status.status, statusId: row.status_id, rating: row.rating,
    finished: row.last_read_date, started: row.first_started_reading_date,
    editionId: row.edition?.id || null, bookbrainz: match, openlibrary,
  })
}
books.sort((a, b) => (b.finished || '').localeCompare(a.finished || '') || a.title.localeCompare(b.title))
await saveJson(new URL('books.json', folder), { source: 'hardcover', account, importedAt: new Date().toISOString(), books })
console.log('Imported', books.length, 'Hardcover books;', books.filter(b => b.bookbrainz.status === 'matched').length, 'matched to BookBrainz by ISBN.')
console.log('Open Library fallback:', books.filter(b => b.openlibrary?.status === 'matched').length, 'ISBN matches.')
