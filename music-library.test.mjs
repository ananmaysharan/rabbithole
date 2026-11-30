import test from 'node:test'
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
  assert.equal(library.albums.size, 1)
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
  assert.deepEqual([...artists.get('guest').albums].map(a => a.id), ['album'])
  assert.equal(artists.get('solo').songs.size, 1)
  assert.equal(artists.get('other').albums.size, 0)
  assert.equal(artists.get('lastfm:alex').songs.size, 1)
  assert.deepEqual([...artists.get('lastfm:guest').songs].map(s => s.title), ['No ID'])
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
