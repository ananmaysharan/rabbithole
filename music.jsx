import { DetailBubble, DetailScene } from './detail.jsx'
import { CoverCard, CoverGallery } from './cover-gallery.jsx'
import { Fragment, useMemo } from 'react'
import { Status, useOpenPage, useResource } from './ui.jsx'
import { PersonPortrait, SphereHeading } from './sphere-face.jsx'
import soundtrackIndex from './data/soundtracks.json'
import { buildLibrary, descriptionKey } from './music-library.js'

// A fresh checkout can open the library before the first personal import.
const files = import.meta.glob('./data/{music-plays,music-catalog,music-suggestions,music-artist-portraits}.json', { eager: true, import: 'default' })
const history = files['./data/music-plays.json'] || { username: '', plays: [] }
const catalog = files['./data/music-catalog.json'] || { releases: {}, recordings: {} }
const candidates = files['./data/music-suggestions.json']?.songs || []
const suggestions = new Map(candidates.map(row => [descriptionKey(row), row.suggestion]))
// Discard personal matches saved by older versions when this account next opens the app.
try { localStorage.removeItem('marginalia:lastfm:matches:' + history.username.toLowerCase()) } catch {}
const albumTitles = files['./data/music-suggestions.json']?.albumTitles
const library = buildLibrary(history.plays, catalog, suggestions, albumTitles)
const suggestionStatus = entry => entry.hasSuggestion ? 'Suggested match available' : 'No suggested match'
const tracklists = new Map()
const portraits = files['./data/music-artist-portraits.json'] || {}

function tracklist(releaseId) {
  if (!tracklists.has(releaseId)) {
    const pending = fetch('./api/album-tracks/' + releaseId + '?v=4').then(response => {
      if (!response.ok) throw new Error('Could not load tracklist')
      return response.json()
    }).catch(error => { tracklists.delete(releaseId); throw error })
    tracklists.set(releaseId, pending)
  }
  return tracklists.get(releaseId)
}

function albumPage(album) {
  return { artDetail: true, id: 'album-' + album.id, label: album.title, content: <Album album={album} /> }
}

export function soundtrackPage(id) {
  const info = soundtrackIndex.albums[id]
  const album = library.albums.get(id) || info && { ...info, id, cover: 'https://coverartarchive.org/release-group/' + id + '/front-250' }
  return album && albumPage(album)
}

function songPage(song) {
  return { artDetail: true, id: 'song-' + encodeURIComponent(song.id || song.entries[0].source), label: song.title, content: <Song song={song} /> }
}

function artistPage(artist) {
  const id = 'artist-' + encodeURIComponent(artist.id)
  return { id, zoomId: id, bubbleDive: true, label: artist.name, content: <ArtistAlbums artist={artist} zoomId={id} /> }
}

export function restoreMusicPage({ id }) {
  if (id.startsWith('album-')) return soundtrackPage(id.slice(6))
  if (id.startsWith('song-')) {
    const song = library.songs.get(decodeURIComponent(id.slice(5)))
    return song && songPage(song)
  }
  if (id.startsWith('artist-')) {
    const artist = library.artists.get(decodeURIComponent(id.slice(7)))
    return artist && artistPage(artist)
  }
}

function ArtistNames({ item }) {
  const open = useOpenPage()
  if (!item.artists?.length) return item.artist
  return item.artists.map((credit, i) => {
    const artist = library.artists.get(credit.id)
    return <Fragment key={i}>{artist ?
      <button className="artist-link" onClick={e => open(artistPage(artist), e.currentTarget)}>{credit.name}</button> : credit.name}{credit.join}</Fragment>
  })
}

function TrackRow({ item, destination }) {
  const open = useOpenPage()
  return <div className="track-row">
    {destination ? <button className="music-title" data-page-id={destination.id} onClick={e => open(destination, e.currentTarget)}>{item.title}</button>
      : <span className="music-title">{item.title}</span>}
    <small>{destination ? <ArtistNames item={item} /> : item.artist}</small>
  </div>
}

function AlbumCover({ item: album, style }) {
  const open = useOpenPage()
  return <CoverCard pageId={'album-' + album.id} src={album.cover} title={album.title} label={[album.title, album.artist].filter(Boolean).join(' — ')}
    style={style} onClick={e => open(albumPage(album), e.currentTarget)} />
}

function AlbumTracks({ album }) {
  const resource = useResource(tracklist, album.release)
  if (!resource.data) return <Status resource={resource} loading="Loading tracks…" error="Couldn’t load this tracklist." />
  const listed = new Set(resource.data.map(track => track.mbid))
  const extras = [...library.songs.values()].filter(song => song.id && !listed.has(song.id)
    && song.entries.some(entry => entry.groupId === album.id)).sort((a, b) => b.recent - a.recent)
  return <>
    <ol className="track-list" aria-label="Album tracklist">{resource.data.map((track, i) => {
      const song = library.songs.get(track.mbid)
      const item = { title: track.number + '. ' + track.title, artist: track.artist, artists: track.artists ?? song?.artists }
      return <li key={i} aria-disabled={song ? undefined : true}><TrackRow item={item} destination={song && songPage(song)} /></li>
    })}</ol>
    {extras.length > 0 && <><h3>Also played on this album</h3><ul className="track-list">{extras.map(song =>
      <li key={song.id}><TrackRow item={song} destination={songPage(song)} /></li>)}</ul></>}
  </>
}

function ArtistBubble({ item }) {
  const credit = item.artists?.length === 1 && item.artists[0]
  const artist = credit && library.artists.get(credit.id)
  const label = item.artists?.length > 1 ? 'Artists' : 'Artist'
  const preview = item.artist || item.artists?.map(person => person.name + (person.join || '')).join('')
  if (artist) {
    const page = artistPage(artist)
    return <DetailBubble label={label} page={page} person={{ name: artist.name, src: portraits[artist.id]?.src, zoomId: page.id }} />
  }
  return <DetailBubble label={label} preview={preview}><ArtistCredits item={item} /></DetailBubble>
}

function ArtistCredits({ item }) {
  const open = useOpenPage()
  const credits = item.artists?.length ? item.artists : [{ name: item.artist }]
  return <ul className="people-grid">{credits.map((credit, i) => {
    const artist = library.artists.get(credit.id)
    const page = artist && artistPage(artist)
    const portrait = <PersonPortrait name={credit.name} src={portraits[credit.id]?.src} zoomId={page?.id} />
    return <li key={credit.id || i}>{page ? <button className="person-link" onClick={e => open(page, e.currentTarget)}>{portrait}</button> : portrait}</li>
  })}</ul>
}

function Album({ album }) {
  return <DetailScene title={album.title} art={album.cover} square showTitle>
    {(album.artist || album.artists?.length > 0) && <ArtistBubble item={album} />}
    <DetailBubble label="Tracklist" plain>{album.release ? <AlbumTracks album={album} /> : <p>No tracklist available for this album.</p>}</DetailBubble>
  </DetailScene>
}

function Song({ song }) {
  const open = useOpenPage()
  const plays = song.entries.flatMap(entry => entry.times.map(time => ({
    time, album: library.albums.get(entry.groupId), sourceAlbum: entry.album,
  }))).sort((a, b) => b.time - a.time)
  return <DetailScene title={song.title} art={song.cover} square>
    <ArtistBubble item={song} />
    <DetailBubble label="Last.fm plays" preview={String(plays.length)}><ul className="play-history">{plays.map(({ time, album, sourceAlbum }, i) =>
      <li key={i}>{new Date(time * 1000).toLocaleString()}{album ? <> · <button onClick={e => open(albumPage(album), e.currentTarget)}>{album.title}</button></>
        : sourceAlbum && ' · ' + sourceAlbum}</li>)}</ul></DetailBubble>
    {song.id ? <DetailBubble label="MusicBrainz" preview="Matched by ID" href={'https://musicbrainz.org/recording/' + encodeURIComponent(song.id)} />
      : <DetailBubble label="Recording match" preview={suggestionStatus(song.entries[0])}><p>{suggestionStatus(song.entries[0])}</p></DetailBubble>}
  </DetailScene>
}

function ArtistAlbums({ artist, zoomId }) {
  const albums = useMemo(() => [...artist.albums].sort((a, b) => b.recent - a.recent), [artist])
  return <>
    <SphereHeading zoomId={zoomId} src={portraits[artist.id]?.src}>{artist.name}</SphereHeading>
    {albums.length ? <div className="media-grid artist-albums" id={zoomId + '-albums'}>{albums.map(album =>
      <AlbumCover key={album.id} item={album} />)}</div> : <p>No matched albums or EPs yet.</p>}
  </>
}

export function Music() {
  const albums = useMemo(() => [...library.albums.values()].sort((a, b) => b.recent - a.recent), [])
  return <div id="music-albums">{albums.length ? <CoverGallery items={albums} Card={AlbumCover} aspect={1} />
    : <p className="gallery-empty">No matched albums or EPs yet.</p>}</div>
}
