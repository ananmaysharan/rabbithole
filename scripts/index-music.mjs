import { readFile } from 'node:fs/promises'
import { apiClient, saveJson } from './music-http.mjs'

const folder = new URL('../data/', import.meta.url)
const file = new URL('music-catalog.json', folder)
const { plays } = JSON.parse(await readFile(new URL('music-plays.json', folder)))
let catalog
try { catalog = JSON.parse(await readFile(file)) } catch (error) {
  if (error.code !== 'ENOENT') throw error
  catalog = { releases: {}, recordings: {}, checked: {} }
  await saveJson(file, catalog)
}

const get = apiClient()
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
function artistFields(row) {
  const artists = row['artist-credit'].map(a => ({ id: a.artist.id, name: a.name, join: a.joinphrase || '' }))
  return { artist: artists.map(a => a.name + a.join).join(''), artists }
}
const date = new Date().toISOString().slice(0, 10)
const retryAfter = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)

async function find(type, field, ids) {
  const expression = '(' + ids.join(' OR ') + ')'
  const query = field.split(' ').map(name => name + ':' + expression).join(' OR ')
  const url = new URL('https://musicbrainz.org/ws/2/' + type)
  url.search = new URLSearchParams({ fmt: 'json', limit: '100', query })
  const result = await get(url)
  const rows = result[type + 's']
  if (!Array.isArray(rows) || result.count > rows.length) throw new Error('Incomplete MusicBrainz response')
  return rows
}

async function releases(ids) {
  for (const row of await find('release', 'reid', ids)) {
    const group = row['release-group']
    if (ids.includes(row.id) && group?.id) {
      catalog.releases[row.id] = { id: group.id, title: group.title, ...artistFields(row), type: group['primary-type'] }
    }
  }
}

async function recordings(ids) {
  const hits = await find('recording', 'rid tid', ids)
  if (!hits.length) return
  function link(id, row) {
    catalog.recordings[id] = { id: row.id, title: row.title, ...artistFields(row) }
  }
  for (const row of hits) {
    if (ids.includes(row.id)) link(row.id, row)
    for (const release of row.releases || []) for (const medium of release.media || []) {
      for (const track of medium.track || []) if (ids.includes(track.id)) link(track.id, row)
    }
  }
  const missing = ids.filter(id => !catalog.recordings[id])
  if (!missing.length) return
  // Search only shows a sample of each recording’s releases. A singleton exact-ID
  // query can establish the relationship even when that particular track is omitted.
  if (ids.length === 1) {
    if (hits.length === 1) link(ids[0], hits[0])
    return
  }
  // Several track IDs can point at the same recording. Check remaining IDs even
  // when every hit was already mapped to a different input.
  const split = Math.ceil(missing.length / 2)
  await recordings(missing.slice(0, split))
  if (missing.length > split) await recordings(missing.slice(split))
}

for (const [key, field, resolve] of [['releases', 'releaseId', releases], ['recordings', 'trackId', recordings]]) {
  const ids = [...new Set(plays.map(p => p[field]).filter(id => uuid.test(id)))]
    .filter(id => !catalog[key][id] && !(catalog.checked[key + id] >= retryAfter))
  for (let start = 0; start < ids.length; start += 40) {
    const batch = ids.slice(start, start + 40)
    await resolve(batch)
    for (const id of batch) {
      if (!catalog[key][id]) catalog.checked[key + id] = date
      else delete catalog.checked[key + id]
    }
    await saveJson(file, catalog)
    if (start % 200 === 0) console.log(key, start + batch.length, '/', ids.length)
  }
}

// Exact entity lookups follow MusicBrainz merges that the search index can miss.
for (const [collection, type, field] of [['releases', 'release', 'releaseId'], ['recordings', 'recording', 'trackId']]) {
  const ids = [...new Set(plays.map(p => p[field]).filter(id => uuid.test(id)))].filter(id =>
    !catalog[collection][id] && !(catalog.checked['direct' + type + id] >= retryAfter))
  for (const [index, id] of ids.entries()) {
    const url = new URL('https://musicbrainz.org/ws/2/' + type + '/' + id)
    url.search = new URLSearchParams({ fmt: 'json', inc: type === 'release' ? 'release-groups+artist-credits' : 'artist-credits' })
    try {
      const row = await get(url)
      if (type === 'recording') catalog.recordings[id] = { id: row.id, title: row.title, ...artistFields(row) }
      else {
        const g = row['release-group']
        catalog.releases[id] = { id: g.id, title: g.title, type: g['primary-type'], ...artistFields(row) }
      }
      delete catalog.checked[collection + id]
    } catch (error) {
      if (error.status !== 404) throw error
      catalog.checked['direct' + type + id] = date
    }
    if ((index + 1) % 10 === 0 || index + 1 === ids.length) {
      await saveJson(file, catalog)
      console.log('Checked old IDs', type, index + 1, '/', ids.length)
    }
  }
}

// Earlier catalogs stored only the display credit. Backfill the artist IDs by exact
// release or recording ID, including recordings reached through an old track ID.
for (const [key, type, field] of [['releases', 'release', 'reid'], ['recordings', 'recording', 'rid']]) {
  const missing = new Map()
  for (const [sourceId, item] of Object.entries(catalog[key])) {
    if (item.artists) continue
    const id = type === 'recording' ? item.id : sourceId
    if (catalog.checked['artists' + type + id] >= retryAfter) continue
    if (!missing.has(id)) missing.set(id, [])
    missing.get(id).push(item)
  }
  const ids = [...missing.keys()]
  for (let start = 0; start < ids.length; start += 40) {
    for (const row of await find(type, field, ids.slice(start, start + 40))) {
      for (const item of missing.get(row.id) || []) Object.assign(item, artistFields(row))
      missing.delete(row.id)
    }
    await saveJson(file, catalog)
    if (start % 200 === 0) console.log('Artist credits', type, start + 1, '/', ids.length)
  }
  for (const [id, items] of missing) {
    const url = new URL('https://musicbrainz.org/ws/2/' + type + '/' + id)
    url.search = 'inc=artist-credits&fmt=json'
    try {
      const fields = artistFields(await get(url))
      for (const item of items) Object.assign(item, fields)
    } catch (error) {
      if (error.status !== 404) throw error
      catalog.checked['artists' + type + id] = date
    }
    await saveJson(file, catalog)
  }
}
