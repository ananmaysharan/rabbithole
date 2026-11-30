export function descriptionKey(play) {
  return JSON.stringify([play.artist, play.title, play.album].map(text => text.trim().normalize('NFC').toLowerCase()))
}

export function recordingIdsByTitle(tracks) {
  const titles = new Map()
  for (const track of tracks) {
    const title = track.title?.trim().normalize('NFC').toLowerCase()
    if (!title) continue
    const previous = titles.get(title)
    titles.set(title, !titles.has(title) || previous === track.mbid ? track.mbid : null)
  }
  return Object.fromEntries([...titles].filter(([, id]) => id))
}

export function buildLibrary(plays, catalog, suggestions, albumTitles = {}) {
  const songs = new Map()
  const albums = new Map()
  const bySource = new Map()
  const artists = new Map()
  // Keep a Last.fm-only credit browsable without asserting a MusicBrainz identity.
  function sourceCredit(name, id) {
    return [{ id: id || 'lastfm:' + name.trim().normalize('NFC').toLowerCase(), name, join: '' }]
  }
  function artistLibrary(credit) {
    if (!artists.has(credit.id)) artists.set(credit.id, { id: credit.id, name: credit.name, albums: new Set(), songs: new Set() })
    return artists.get(credit.id)
  }
  for (const play of plays) {
    const description = descriptionKey(play)
    const source = JSON.stringify([description, play.trackId, play.releaseId, play.artistId])
    const observed = bySource.get(source)
    if (observed) {
      observed.times.push(play.time)
      observed.cover ||= play.cover
    } else {
      const suggestion = suggestions.get(description)
      bySource.set(source, { ...play, source, times: [play.time],
        suggestedRecordingId: suggestion?.recordingMbid,
        suggestedGroupId: !catalog.releases[play.releaseId] && suggestion?.releaseMbid
          ? catalog.releases[suggestion.releaseMbid]?.id : undefined,
        hasSuggestion: Boolean(suggestion)
        || Boolean(albumTitles[play.releaseId]?.includes(play.title.trim().normalize('NFC').toLowerCase())) })
    }
  }
  for (const entry of bySource.values()) {
    const recording = catalog.recordings[entry.trackId]
    const key = recording?.id || entry.source
    entry.times.sort((a, b) => b - a)
    let song = songs.get(key)
    if (!song) {
      const artist = recording?.artist || entry.artist
      song = { id: recording?.id, title: recording?.title ?? entry.title, artist,
        artists: recording?.artists ?? sourceCredit(artist, artist === entry.artist ? entry.artistId : null),
        entries: [], cover: '', recent: 0 }
      songs.set(key, song)
    }
    for (const credit of song.artists) artistLibrary(credit).songs.add(song)
    song.entries.push(entry)
    song.cover ||= entry.cover
    song.recent = Math.max(song.recent, entry.times[0])

    const group = catalog.releases[entry.releaseId]
    if (group?.type !== 'Album' && group?.type !== 'EP') continue
    entry.groupId = group.id
    if (!albums.has(group.id)) albums.set(group.id, { ...group, editions: new Map(), cover: '', recent: 0 })
    const album = albums.get(group.id)
    album.artists ||= sourceCredit(album.artist)
    for (const credit of [...album.artists, ...song.artists]) artistLibrary(credit).albums.add(album)
    album.cover ||= entry.cover
    album.recent = Math.max(album.recent, entry.times[0])
    const release = entry.releaseId
    album.editions.set(release, (album.editions.get(release) || 0) + entry.times.length)
  }
  for (const album of albums.values()) {
    // Use the most listened-to edition for the track order, with a stable tie-break.
    album.release = [...album.editions].sort(([a, n], [b, m]) => m - n || a.localeCompare(b))[0][0]
  }
  return { songs, albums, artists }
}

// Plays from different editions of the same album can complete its tracklist.
export function albumListens(library, editions = {}) {
  const byAlbum = new Map()
  for (const song of library.songs.values()) {
    for (const entry of song.entries) {
      const groupId = entry.groupId || entry.suggestedGroupId
      if (!library.albums.has(groupId)) continue
      let id = song.id || entry.suggestedRecordingId
      if (!id && entry.hasSuggestion) {
        const titles = editions[entry.releaseId]?.recordingIdsByTitle
        const title = entry.title.trim().normalize('NFC').toLowerCase()
        if (titles && Object.hasOwn(titles, title)) id = titles[title]
      }
      if (!id) continue
      if (!byAlbum.has(groupId)) byAlbum.set(groupId, new Map())
      const counts = byAlbum.get(groupId)
      counts.set(id, (counts.get(id) || 0) + entry.times.length)
    }
  }
  return byAlbum
}

export function heardFullEdition(trackIds, plays) {
  if (!trackIds?.length || !plays) return false
  const remaining = new Map(plays)
  for (const id of trackIds) {
    const count = remaining.get(id) || 0
    if (!id || !count) return false
    remaining.set(id, count - 1)
  }
  return true
}

export function fullAlbumCount(library, editions) {
  const listens = albumListens(library, editions)
  let count = 0
  for (const album of library.albums.values()) {
    if ([...album.editions.keys()].some(id => heardFullEdition(editions[id]?.recordings, listens.get(album.id)))) count++
  }
  return count
}
