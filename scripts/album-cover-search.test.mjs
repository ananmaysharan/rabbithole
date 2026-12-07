import assert from 'node:assert/strict'
import test from 'node:test'
import { albumQuery, matchAlbum, searchAlbums } from './album-cover-search.mjs'
import { applyAlbumCovers } from '../music-library.js'

const album = { artist: 'First, Second', title: 'It’s Blue' }
const group = { id: 'group', title: "It's Blue", 'artist-credit': [
  { name: 'First', artist: { name: 'First' }, joinphrase: ' & ' },
  { name: 'Second', artist: { name: 'Second' } },
], releases: [{ id: 'edition', title: "It's Blue" }] }

test('cover lookups require the whole title and the full ordered artist credit', () => {
  assert.deepEqual(matchAlbum(album, [group]), { group: 'group', releases: ['edition'] })
  for (const change of [{ artist: 'Second' }, { artist: 'Second, First' }, { title: "It's Blue (Live)" }]) {
    assert.equal(matchAlbum({ ...album, ...change }, [group]), null)
  }
  assert.equal(matchAlbum(album, [group, { ...group, id: 'another' }]), null)
  assert.ok(albumQuery({ title: 'A "quote"', artist: 'A' }).includes(String.raw`A \"quote\"`))
})

test('cover search considers ambiguities on later result pages', async () => {
  const unrelated = Array.from({ length: 99 }, (_, i) => ({ ...group, id: 'x' + i, title: 'Other', releases: [] }))
  const results = [group, ...unrelated, { ...group, id: 'another' }]
  const matches = await searchAlbums([album], async url => {
    const offset = Number(url.searchParams.get('offset'))
    return { count: results.length, offset, 'release-groups': results.slice(offset, offset + 100) }
  })
  assert.deepEqual(matches, [null])
})

test('resolved artwork is shared by gallery and tracks and respects a newer imported cover', () => {
  const albums = new Map([['a', { id: 'a', cover: '' }], ['b', { id: 'b', cover: 'new' }]])
  const songs = new Map([['s', { cover: '', entries: [{ groupId: 'a' }] }]])
  applyAlbumCovers({ albums, songs }, { a: { source: '', cover: 'found' }, b: { source: '', cover: 'stale' } })
  assert.equal(albums.get('a').cover, 'found')
  assert.equal(songs.get('s').cover, 'found')
  assert.equal(albums.get('b').cover, 'new')
})
