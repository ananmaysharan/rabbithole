// ISBNs identify editions. Titles are never used to assert a BookBrainz match.
export function isbn13(value) {
  const isbn = String(value || '').replace(/[\s-]/g, '').toUpperCase()
  if (/^\d{9}[\dX]$/.test(isbn)) {
    const sum = [...isbn].reduce((n, c, i) => n + (c === 'X' ? 10 : Number(c)) * (10 - i), 0)
    if (sum % 11) return null
    const base = '978' + isbn.slice(0, 9)
    const check = (10 - [...base].reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0) % 10) % 10
    return base + check
  }
  if (!/^97[89]\d{10}$/.test(isbn)) return null
  return [...isbn].reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0) % 10 ? null : isbn
}

function isbn10(isbn) {
  if (!isbn.startsWith('978')) return null
  const base = isbn.slice(3, 12)
  const check = (11 - [...base].reduce((n, c, i) => n + Number(c) * (10 - i), 0) % 11) % 11
  return base + (check === 10 ? 'X' : check)
}

export function bookbrainzClient(get) {
  const base = 'https://api.bookbrainz.org/1/'
  return async function matchEdition(isbn) {
    const candidates = new Map()
    for (const query of [isbn, isbn10(isbn)].filter(Boolean)) {
      for (let offset = 0; ;) {
        const url = new URL('search', base)
        url.search = new URLSearchParams({ q: query, type: 'edition', size: '20', from: String(offset) })
        const result = await get(url)
        const rows = result.searchResult
        const total = result.totalCount ?? result.searchCount
        if (!Array.isArray(rows) || !Number.isInteger(total)) throw new Error('Incomplete BookBrainz search response')
        for (const row of rows) candidates.set(row.bbid, row)
        offset += rows.length
        if (offset >= total) break
        if (!rows.length) throw new Error('Incomplete BookBrainz search page')
      }
    }
    const matches = []
    for (const candidate of candidates.values()) {
      if (!/^[a-f0-9-]{36}$/i.test(candidate.bbid || '')) throw new Error('Invalid BookBrainz identifier')
      const { identifiers } = await get(new URL('edition/' + candidate.bbid + '/identifiers', base))
      if (!Array.isArray(identifiers)) throw new Error('Missing BookBrainz identifiers')
      if (identifiers.some(id => /isbn/i.test(id.type) && isbn13(id.value) === isbn)) matches.push(candidate)
    }
    if (matches.length !== 1) return { status: matches.length ? 'ambiguous' : 'unmatched', isbn }
    const edition = await get(new URL('edition/' + matches[0].bbid, base))
    return { status: 'matched', isbn, edition }
  }
}
