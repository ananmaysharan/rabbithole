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

export function buildLibrary(plays, catalog, suggestions = new Map(), albumTitles = {}) {
  const songs = new Map()
  const albums = new Map()
  const bySource = new Map()
  const artists = new Map()
  // A credit can be browsed before its MusicBrainz identity is known.
  function sourceCredit(name, id) {
    return [{ id: id || 'name:' + name.trim().normalize('NFC').toLowerCase(), name, join: '' }]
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
    const recordingId = recording?.id || entry.trackId
    const key = recordingId || entry.source
    entry.times.sort((a, b) => b - a)
    let song = songs.get(key)
    if (!song) {
      const artist = recording?.artist || entry.artist
      song = { id: recordingId, title: recording?.title ?? entry.title, artist,
        artists: entry.artists ?? recording?.artists ?? sourceCredit(artist, artist === entry.artist ? entry.artistId : null),
        entries: [], cover: '', recent: 0 }
      songs.set(key, song)
    }
    for (const credit of song.artists) artistLibrary(credit).songs.add(song)
    song.entries.push(entry)
    song.cover ||= entry.cover
    song.recent = Math.max(song.recent, entry.times[0])

    let group = catalog.releases[entry.releaseId]
    if (group?.type && group.type !== 'Album' && group.type !== 'EP') continue
    if (!group) {
      if (!entry.album) continue
      const artist = entry.albumArtist || entry.artist
      const id = entry.releaseGroupId || (entry.releaseId && 'edition:' + entry.releaseId)
        || 'name:' + encodeURIComponent(JSON.stringify([artist, entry.album].map(s => s.trim().normalize('NFC').toLowerCase())))
      group = { id, title: entry.album, artist }
    }
    entry.groupId = group.id
    if (!albums.has(group.id)) albums.set(group.id, { ...group, editions: new Map(), cover: '', recent: 0, plays: 0 })
    const album = albums.get(group.id)
    album.artists ||= sourceCredit(album.artist)
    for (const credit of [...album.artists, ...song.artists]) artistLibrary(credit).albums.add(album)
    album.plays += entry.times.length
    album.cover ||= entry.cover
    album.recent = Math.max(album.recent, entry.times[0])
    const release = entry.releaseId
    if (release) album.editions.set(release, (album.editions.get(release) || 0) + entry.times.length)
  }
  for (const album of albums.values()) {
    // Use the most listened-to edition for the track order, with a stable tie-break.
    album.release = [...album.editions].sort(([a, n], [b, m]) => m - n || a.localeCompare(b))[0]?.[0]
  }
  return { songs, albums, artists }
}

// Artwork enrichment leaves gallery entries, editions, and play counts intact.
export function applyAlbumCovers(library, covers) {
  if (!covers) return
  for (const album of library.albums.values()) {
    const row = covers[album.id]
    if (row?.cover && row.source === album.cover) album.cover = row.cover
  }
  for (const song of library.songs.values()) {
    for (const entry of song.entries) {
      const row = covers[entry.groupId]
      if (row?.cover && (!song.cover || song.cover === row.source) && library.albums.get(entry.groupId)?.cover === row.cover) {
        song.cover = row.cover
        break
      }
    }
  }
}

// Plays from different editions of the same album can complete its tracklist.
export function albumListens(library, editions = {}) {
  const byAlbum = new Map()
  for (const song of library.songs.values()) {
    for (const entry of song.entries) {
      const groupId = entry.suggestedGroupId && !library.albums.get(entry.groupId)?.editions.size
        ? entry.suggestedGroupId : entry.groupId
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
