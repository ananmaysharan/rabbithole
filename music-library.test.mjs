import test from 'node:test'
import { tileAlbums, wallDefaults } from './album-wall.js'
import assert from 'node:assert/strict'
import { buildLibrary, descriptionKey, fullAlbumCount, recordingIdsByTitle } from './music-library.js'

test('recording IDs merge plays across editions and keep identically titled recordings apart', () => {
  const record = { id: 'recording', title: 'Song', artist: 'Artist' }
  const group = { id: 'album', type: 'EP', title: 'The EP', artist: 'Artist' }
  const catalog = { recordings: { first: record, second: record, live: { ...record, id: 'live' } },
    releases: { a: group, b: group, single: { ...group, id: 'single', type: 'Single' } } }
  const play = { title: 'Song', artist: 'Artist', album: 'The EP', releaseId: 'a', time: 1, trackId: 'first' }
  const plays = [play, { ...play, trackId: 'second', releaseId: 'b' }, { ...play, trackId: 'live', releaseId: 'single' },
    { ...play, trackId: null }, { ...play, trackId: null, album: 'Other', releaseId: null }]
  const suggestions = new Map([[descriptionKey(play), { recordingMbid: record.id }]])
  const library = buildLibrary(plays, catalog, suggestions)
  assert.equal(library.albums.size, 2)
  assert.equal(library.albums.get('album').plays, 3)
  assert.equal(library.songs.size, 4)
  assert.equal(library.songs.get('recording').entries.length, 2)
  const entries = [...library.songs.values()].flatMap(song => song.entries)
  assert.equal(entries.flatMap(e => e.times).length, plays.length)
  assert.equal(entries.find(e => !e.trackId && e.releaseId).hasSuggestion, true)
  assert.equal(entries.find(e => !e.releaseId).hasSuggestion, false)
  const albumOnly = buildLibrary(plays, catalog, new Map(), { a: ['song'] })
  assert.equal(albumOnly.songs.size, 4)
  assert.equal([...albumOnly.songs.values()].find(s => !s.id && s.entries[0].releaseId).entries[0].hasSuggestion, true)
})

test('artist pages include played collaborations and their albums, and distinguish homonymous artist IDs', () => {
  const solo = { id: 'solo', name: 'Alex', join: ' feat. ' }
  const guest = { id: 'guest', name: 'Guest', join: '' }
  const namesake = { id: 'other', name: 'Alex', join: '' }
  const group = { id: 'album', type: 'Album', artist: 'Alex', artists: [solo] }
  const catalog = { releases: { edition: group }, recordings: {
    duet: { id: 'duet', title: 'Duet', artist: 'Alex feat. Guest', artists: [solo, guest] },
    other: { id: 'other-track', title: 'Solo', artist: 'Alex', artists: [namesake] },
  } }
  const base = { title: 'Duet', artist: 'Alex', album: 'Album', time: 1, trackId: 'duet', releaseId: 'edition', artistId: 'solo' }
  const { artists } = buildLibrary([base, base, { ...base, trackId: 'other', releaseId: null, artistId: 'other' },
    { ...base, title: 'Unknown', trackId: null, releaseId: null, artistId: null },
    { ...base, title: 'Other guest song', artist: 'Guest', artistId: 'guest', trackId: null, releaseId: null },
    { ...base, title: 'No ID', artist: 'Guest', artistId: null, trackId: null, releaseId: null }], catalog, new Map())
  assert.deepEqual([...artists.get('guest').songs].map(s => s.title), ['Duet', 'Other guest song'])
  assert([...artists.get('guest').albums].some(album => album.id === 'album'))
  assert.equal(artists.get('solo').songs.size, 1)
  assert.equal(artists.get('other').albums.size, 1)
  assert.equal(artists.get('name:alex').songs.size, 1)
  assert.deepEqual([...artists.get('name:guest').songs].map(s => s.title), ['No ID'])
})


test('complete albums require every recording on one edition and count the group once', () => {
  const group = { id: 'album', type: 'Album', title: 'Album', artist: 'Artist' }
  const catalog = { releases: { a: group, b: group, c: { ...group, id: 'other' } },
    recordings: { hit: { id: 'hit', title: 'Hit', artist: 'Artist' }, deep: { id: 'deep', title: 'Deep cut', artist: 'Artist' } } }
  const play = { title: 'Hit', artist: 'Artist', album: 'Album', time: 1, trackId: 'hit', releaseId: 'a' }
  const editions = { a: { recordings: ['hit', 'deep'] }, b: { recordings: ['hit', 'deep', 'bonus'] } }
  const count = (plays, tracks = editions) => fullAlbumCount(buildLibrary(plays, catalog, new Map()), tracks)
  assert.equal(count([play, play, { ...play, trackId: null }, { ...play, trackId: 'deep', releaseId: 'c' }]), 0)
  const heard = [play, { ...play, trackId: 'deep', releaseId: 'b' }]
  assert.equal(count(heard), 1)
  assert.equal(count(heard, { a: editions.a, b: editions.a }), 1)
  assert.equal(count(heard, { a: { recordings: ['hit', 'hit'] } }), 0)
  assert.equal(count(heard, { a: { length: 2 }, b: { recordings: [] } }), 0)
})

test('full albums can combine verified plays and both kinds of suggestions', () => {
  const group = { id: 'group', type: 'EP', title: 'The EP', artist: 'Artist' }
  const catalog = { releases: { edition: group }, recordings: { first: { id: 'r1', title: 'First', artist: 'Artist' } } }
  const play = { artist: 'Artist', album: 'The EP', time: 1, releaseId: 'edition' }
  const first = { ...play, title: 'First', trackId: 'first' }
  const second = { ...play, title: 'Second', releaseId: null }
  const third = { ...play, title: 'Third' }
  const suggestions = new Map([
    [descriptionKey(first), { recordingMbid: 'wrong' }],
    [descriptionKey(second), { recordingMbid: 'r2', releaseMbid: 'edition' }],
  ])
  const library = buildLibrary([first, second, third], catalog, suggestions, { edition: ['third'] })
  const tracks = [{ title: 'Third', mbid: 'r3' }]
  const count = rows => fullAlbumCount(library, { edition: {
    recordings: ['r1', 'r2', 'r3'], recordingIdsByTitle: recordingIdsByTitle(rows),
  } })
  assert.equal(count(tracks), 1)
  assert.equal(count([...tracks, { title: 'THIRD', mbid: 'alternative' }]), 0)
  suggestions.get(descriptionKey(second)).releaseMbid = 'unrelated'
  assert.equal(fullAlbumCount(buildLibrary([first, second], catalog, suggestions), {
    edition: { recordings: ['r1', 'r2'] },
  }), 0)
})

test('listens with no catalog entries keep native recording IDs, named albums and simultaneous plays', () => {
  const p = { time: 1, artist: 'Sample', title: 'Track', album: 'Unindexed', trackId: 'recording', releaseId: null }
  const lib = buildLibrary([p, p, { ...p, title: 'Untitled', album: '', trackId: null }], { releases: {}, recordings: {} })
  assert.equal(lib.songs.size, 2)
  assert.equal(lib.songs.get('recording').entries[0].times.length, 2)
  const album = [...lib.albums.values()][0]
  assert.equal(album.title, 'Unindexed')
  assert.equal(album.plays, 2)
  assert.equal(album.release, undefined)
  assert.equal(album.id, lib.songs.get('recording').entries[0].groupId)
})

test('album wall covers every grid cell exactly once for different library and viewport sizes', () => {
  for (const n of [...Array.from({ length: 65 }, (_, i) => i + 1), 103, 1229]) {
    const albums = Array.from({ length: n }, (_, i) => ({ plays: 1 + i * 11 % 78 }))
    for (const columns of [4, 8, 12, 16, 20, 28, 32]) {
      for (const settings of [wallDefaults,
        { ...wallDefaults, packing: 'first', maxSpan: 2, lookAhead: 1, playWeight: 0.25 },
        { ...wallDefaults, maxSpan: 6, lookAhead: 40, playWeight: 2 },
      ]) {
        const wall = tileAlbums(albums, columns, settings)
        const cells = new Uint8Array(wall.columns * wall.rows)
        for (const { x, y, size } of wall.tiles) {
          assert.ok(size >= 1 && size <= settings.maxSpan)
          assert.ok(x >= 0 && x + size <= wall.columns && y >= 0 && y + size <= wall.rows)
          for (let row = y; row < y + size; row++) {
            for (let col = x; col < x + size; col++) cells[row * wall.columns + col]++
          }
        }
        assert.ok(cells.every(count => count === 1))
        assert.equal(wall.tiles.length, albums.length)
      }
    }
  }
})

test('the album wall interlocks different play-weighted sizes and keeps listening periods together', () => {
  const albums = Array.from({ length: 720 }, (_, i) => ({ plays: 2 ** (i * 7 % 6) }))
  const settings = { packing: 'best', maxSpan: 4, playWeight: 1, lookAhead: 16 }
  const wall = tileAlbums(albums, 20, settings)
  assert.deepEqual(tileAlbums(albums, 20, settings), wall)
  assert.deepEqual(new Set(wall.tiles.map(tile => tile.size)), new Set([1, 2, 3, 4]))
  const averageArea = plays => {
    const tiles = wall.tiles.filter((_, i) => albums[i].plays === plays)
    return tiles.reduce((sum, tile) => sum + tile.size ** 2, 0) / tiles.length
  }
  assert.ok(averageArea(32) > averageArea(4) && averageArea(4) > averageArea(1))
  for (let end = 60; end < albums.length - 120; end += 60) {
    const recent = wall.tiles.slice(end - 60, end)
    const older = wall.tiles.slice(end + 60, end + 120)
    assert.ok(Math.max(...recent.map(tile => tile.y)) <= Math.min(...older.map(tile => tile.y)))
  }
})
