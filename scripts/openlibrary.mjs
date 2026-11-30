import { isbn13 } from './bookbrainz.mjs'

export function openLibraryClient(get) {
  const base = 'https://openlibrary.org'
  const text = value => typeof value === 'string' ? value : value?.value || ''
  return async function matchEdition(isbn) {
    let edition
    try {
      edition = await get(new URL('/isbn/' + isbn + '.json', base))
    } catch (error) {
      if (error.status === 404) return { status: 'unmatched', isbn }
      throw error
    }
    const matches = [...(edition.isbn_13 || []), ...(edition.isbn_10 || [])]
      .some(value => isbn13(value) === isbn)
    if (!matches || !/^\/books\/OL\d+M$/.test(edition.key || '')) return { status: 'unmatched', isbn }
    // Edition identity is established above. Work and author lookups enrich it.
    let work
    const workKey = edition.works?.[0]?.key
    if (/^\/works\/OL\d+W$/.test(workKey || '')) work = await get(new URL(workKey + '.json', base))
    const authors = []
    for (const credit of work?.authors || edition.authors || []) {
      const key = credit.author?.key || credit.key
      if (!/^\/authors\/OL\d+A$/.test(key || '')) continue
      const author = await get(new URL(key + '.json', base))
      if (author.name) authors.push({ id: key, name: author.name })
    }
    return {
      status: 'matched', isbn, edition: {
        id: edition.key, workId: work?.key || null, title: work?.title || edition.title,
        authors, description: text(work?.description) || text(edition.description),
        pages: edition.number_of_pages, publishers: edition.publishers || [],
        format: edition.physical_format || '',
      },
    }
  }
}
