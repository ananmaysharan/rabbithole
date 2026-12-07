const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'")
  .replace(/[“”]/g, '"').replace(/[‐‑–—]/g, '-').replace(/\s+/g, ' ').trim()

const quote = value => '"' + value.replace(/["\\]/g, '\\$&') + '"'

export function albumQuery({ artist, title }) {
  return '((releasegroup:' + quote(title) + ' OR release:' + quote(title) + ') AND artist:' + quote(artist) + ')'
}

// Retain artist order and edition qualifiers. Two different release groups
// with the same artist and title cannot establish which cover belongs here.
export function matchAlbum(album, groups) {
  const title = normalize(album.title)
  const artist = normalize(album.artist)
  const matches = groups.filter(group => {
    const credits = group['artist-credit'] || []
    const spellings = ['name', 'canonical'].flatMap(mode => {
      const names = credits.map(c => mode === 'canonical' ? c.artist.name : c.name || c.artist.name)
      return [names.map((name, i) => name + (credits[i].joinphrase || '')).join(''), names.join(', ')]
    })
    return spellings.some(s => normalize(s) === artist) && (normalize(group.title) === title ||
      group.releases?.some(r => normalize(r.title) === title))
  })
  if (matches.length !== 1) return null
  const group = matches[0]
  const releases = (group.releases || []).filter(r => normalize(r.title) === title).map(r => r.id)
  return { group: group.id, releases }
}

export async function searchAlbums(albums, get) {
  const query = albums.map(albumQuery).join(' OR ')
  const groups = new Map()
  for (let offset = 0; ; offset += 100) {
    const url = new URL('https://musicbrainz.org/ws/2/release-group')
    url.search = new URLSearchParams({ fmt: 'json', query, limit: '100', offset: String(offset) })
    const result = await get(url)
    const rows = result['release-groups']
    if (result.offset !== offset || !Array.isArray(rows) || !Number.isInteger(result.count)) throw new Error('Incomplete release group search')
    for (const row of rows) groups.set(row.id, row)
    if (offset + rows.length >= result.count) break
    if (rows.length !== 100) throw new Error('Incomplete release group search page')
  }
  return albums.map(album => matchAlbum(album, [...groups.values()]))
}
