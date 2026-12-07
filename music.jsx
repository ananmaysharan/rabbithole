import { MovieBackdrop } from './movie-backdrop.jsx'
import { ReadingBubbles, restoreReadingPage } from './reading-bubbles.jsx'
import { DetailBubble, DetailScene } from './detail.jsx'
import { tileAlbums } from './album-wall.js'
import { AlbumWallSettings } from './album-wall-controls.jsx'
import { CoverCard, CoverGallery } from './cover-gallery.jsx'
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Status, useOpenPage, useResource } from './ui.jsx'
import { PersonPortrait, SphereHeading } from './sphere-face.jsx'
import thumbnails from 'virtual:cover-thumbnails'
import descriptions from './data/album-descriptions.json'
import soundtrackIndex from './data/soundtracks.json'
import { applyAlbumCovers, buildLibrary, descriptionKey } from './music-library.js'

// A fresh checkout can open the library before the first personal import.
const files = import.meta.glob('./data/{music-plays,music-catalog,music-covers,music-suggestions,music-artist-portraits}.json', { eager: true, import: 'default' })
const snapshot = files['./data/music-plays.json']
const history = snapshot?.source === 'listenbrainz' ? snapshot : { username: '', plays: [] }
export const listenBrainzUser = history.username
const catalog = files['./data/music-catalog.json'] || { releases: {}, recordings: {} }
const candidates = files['./data/music-suggestions.json']?.songs || []
const suggestions = new Map(candidates.map(row => [descriptionKey(row), row.suggestion]))
const albumTitles = files['./data/music-suggestions.json']?.albumTitles
const library = buildLibrary(history.plays, catalog, suggestions, albumTitles)
applyAlbumCovers(library, files['./data/music-covers.json']?.albums)
const visibleAlbums = new Map([...library.albums].filter(([, album]) => Object.hasOwn(thumbnails, album.cover)))
const tracklists = new Map()
const portraits = files['./data/music-artist-portraits.json'] || {}

function tracklist(releaseId) {
  let entry = tracklists.get(releaseId)
  if (!entry) {
    entry = {}
    entry.pending = fetch('./api/album-tracks/' + releaseId + '?v=4').then(response => {
      if (!response.ok) throw new Error('Could not load tracklist')
      return response.json()
    }).then(tracks => (entry.tracks = tracks)).catch(error => { tracklists.delete(releaseId); throw error })
    tracklists.set(releaseId, entry)
  }
  return entry.pending
}

function useTracklist(releaseId) {
  const resource = useResource(tracklist, releaseId)
  return { ...resource, data: tracklists.get(releaseId)?.tracks || resource.data }
}

function albumPage(album) {
  return { artDetail: true, id: 'album-' + album.id, label: album.title, content: <Album album={album} /> }
}

function albumById(id) {
  const info = soundtrackIndex.albums[id]
  return visibleAlbums.get(id) || info && { ...info, id, cover: 'https://coverartarchive.org/release-group/' + id + '/front-250' }
}

export function soundtrackPage(id) {
  const album = albumById(id)
  return album && albumPage(album)
}

function songPage(song, album) {
  const key = encodeURIComponent(song.id || song.entries[0].source)
  const id = (album ? 'album-' + album.id + '/' : '') + 'song-' + key
  const entry = song.entries.find(entry => entry.album) || song.entries[0]
  const release = album || library.albums.get(entry.groupId) || { title: entry.album, cover: song.cover }
  return { id, zoomId: id, bubbleDive: true, label: song.title,
    content: <TrackDetail track={song} album={release} pageId={id} /> }
}

function artistPage(artist, id = 'artist-' + encodeURIComponent(artist.id)) {
  return { id, zoomId: id, bubbleDive: true, label: artist.name, content: <ArtistAlbums artist={artist} zoomId={id} /> }
}

export function restoreMusicPage({ id, label }) {
  const reading = restoreReadingPage(id, 'album')
  if (reading) return reading
  if (id.startsWith('album-') && !id.includes('/')) return soundtrackPage(id.slice(6))
  const feature = /^(album-([^/]+)\/(?:track|song)-[^/]+)\/artist-(.+)$/.exec(id)
  if (feature) {
    const album = albumById(feature[2])
    return album && featurePage({ id: decodeURIComponent(feature[3]), name: label }, album, feature[1])
  }
  const listed = /^album-([^/]+)\/track-(\d+)$/.exec(id)
  if (listed) {
    const album = albumById(listed[1])
    return album && listedTrackPage(album, Number(listed[2]), label)
  }
  const played = /^(?:album-([^/]+)\/)?song-(.+)$/.exec(id)
  if (played) {
    const song = library.songs.get(decodeURIComponent(played[2]))
    const album = played[1] && library.albums.get(played[1])
    return song && (!played[1] || album) && songPage(song, album)
  }
  if (id.startsWith('artist-')) {
    const artist = library.artists.get(decodeURIComponent(id.slice(7)))
    return artist && artistPage(artist)
  }
}

function AlbumCover({ item: album, style }) {
  const open = useOpenPage()
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  function warm() {
    if (album.release) tracklist(album.release).catch(() => {})
  }
  const count = album.plays
  const label = [album.title, album.artist, count != null && count + (count === 1 ? ' play' : ' plays')].filter(Boolean).join(' · ')
  return <CoverCard sharedPoster tilt={false} pageId={'album-' + album.id} src={album.cover} title={album.title} label={label} titleText={label}
    style={style} onPointerEnter={event => {
      if (event.pointerType === 'mouse') timer.current = setTimeout(warm, 120)
    }} onPointerLeave={() => clearTimeout(timer.current)} onFocus={warm} onPointerDown={warm}
    onClick={e => { warm(); open(albumPage(album), e.currentTarget) }} />
}

function AlbumWall({ albums, id }) {
  const wall = useRef(null)
  const { packing, extraColumns, maxSpan, playWeight, lookAhead, gutter } = useContext(AlbumWallSettings)
  const [columns, setColumns] = useState(4)
  useLayoutEffect(() => {
    const grid = wall.current
    function measure() {
      if (grid.clientWidth) setColumns(4 * Math.max(1, Math.round(grid.clientWidth / 235)))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    return () => observer.disconnect()
  }, [])
  const layout = useMemo(() => tileAlbums(albums, Math.max(4, columns + extraColumns),
    { packing, maxSpan, playWeight, lookAhead }), [albums, columns, extraColumns, packing, maxSpan, playWeight, lookAhead])
  const covers = useMemo(() => albums.map((album, i) => {
    const { x, y, size } = layout.tiles[i]
    return <AlbumCover key={album.id} item={album} style={{
      gridColumn: (x + 1) + ' / span ' + size, gridRow: (y + 1) + ' / span ' + size,
    }} />
  }), [albums, layout])
  return <div ref={wall} id={id} className={'cover-grid album-wall' + (id ? ' artist-albums' : '')}
    style={{ '--columns': layout.columns, '--rows': layout.rows, '--sleeve-inset': gutter / 2 + 'px', maxWidth: albums.length * 260 }}>
    {covers}
  </div>
}

function playedTracks(album) {
  return [...library.songs.values()].filter(song => song.entries.some(entry => entry.groupId === album.id))
    .sort((a, b) => b.recent - a.recent)
}

function PlayedTracks({ album }) {
  const tracks = playedTracks(album)
  return tracks.length ? <section className="album-tracks" aria-label="Played tracks">
    <h3>Played tracks</h3><TrackBubbles album={album} tracks={tracks} />
  </section> : null
}

function AlbumTracks({ album }) {
  const resource = useTracklist(album.release)
  const [waitingFor, setWaitingFor] = useState(null)
  useEffect(() => {
    if (resource.data || resource.error) return
    const timer = setTimeout(() => setWaitingFor(album.release), 300)
    return () => clearTimeout(timer)
  }, [album.release, resource.data, resource.error])
  if (!resource.data) return <>
    {(resource.error || waitingFor === album.release) && <PlayedTracks album={album} />}
    <Status resource={resource} loading="Loading tracks…" error="Couldn’t load this tracklist." />
  </>
  const listed = new Set(resource.data.map(track => track.mbid))
  const extras = playedTracks(album).filter(song => !song.id || !listed.has(song.id))
  return <section className="album-tracks" aria-label="Album tracks">
    <TrackBubbles album={album} tracks={resource.data} />
    {extras.length > 0 && <><h3>Also played on this album</h3><TrackBubbles album={album} tracks={extras} /></>}
  </section>
}

function guestCredits(track, album) {
  const albumCredits = album.artists?.length ? album.artists : [{ name: album.artist }]
  const guests = new Map()
  for (const credit of track.artists || library.songs.get(track.mbid)?.artists || []) {
    if (!credit.name || albumCredits.some(main => (main.id && credit.id === main.id) ||
      main.name?.toLowerCase() === credit.name.toLowerCase())) continue
    const key = credit.id || credit.name.toLowerCase()
    if (!guests.has(key)) guests.set(key, credit)
  }
  return [...guests.values()]
}

function featurePage(credit, album, trackId) {
  const key = credit.id || 'name:' + credit.name.toLowerCase()
  const artist = library.artists.get(key)
  if (artist && !trackId.startsWith('album-')) return artistPage(artist)
  const albums = new Set(artist?.albums)
  albums.add(album)
  return artistPage({ id: key, name: credit.name, albums }, trackId + '/artist-' + encodeURIComponent(key))
}

function FeaturedArtists({ guests, album, trackId }) {
  const open = useOpenPage()
  if (!guests.length) return null
  return <div className="track-features" role="group" aria-label="Featured artists">{guests.map(credit => {
    const page = featurePage(credit, album, trackId)
    return <button key={page.id} className="feature-card" type="button" data-page-id={page.id}
      aria-label={'Open artist ' + credit.name} onClick={event => open(page, event.currentTarget)}>
      <PersonPortrait name={credit.name} src={portraits[credit.id]?.src} zoomId={page.id} />
    </button>
  })}</div>
}

function listedTrackPage(album, index, label) {
  const id = 'album-' + album.id + '/track-' + index
  return { id, zoomId: id, label, bubbleDive: true, content: <ListedTrack album={album} index={index} label={label} /> }
}

function TrackDetail({ track, album, pageId, children }) {
  return <article className="track-detail">
    {album.cover && <MovieBackdrop poster={album.cover} active />}
    <header>
      <h2 tabIndex={-1} className="grid-heading track-pearl" data-zoom-id={pageId}>
        <TrackLabel title={track.title} maxSize={32} />
      </h2>
      <FeaturedArtists guests={guestCredits(track, album)} album={album} trackId={pageId} />
      <div className="track-context">
        {(album.artist || track.artist) && <p>{album.artist || track.artist}</p>}
        {album.title && <p>On {album.title}</p>}
      </div>
    </header>
    {children}
  </article>
}

function ListedTrack({ album, index, label }) {
  const resource = useTracklist(album.release)
  const track = resource.data?.[index]
  return <TrackDetail track={track || { title: label }} album={album} pageId={'album-' + album.id + '/track-' + index}>
    {resource.error && <Status resource={resource} error="Couldn’t load this track." />}
    {resource.data && !track && <p>This track is no longer listed on this edition.</p>}
  </TrackDetail>
}

// The label sits inside a rectangle inscribed in the circle. Prefer a single
// line for short titles, then wrap at word boundaries before shrinking further.
function TrackLabel({ title, maxSize = 18 }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const label = ref.current
    const button = label.parentElement
    function fit() {
      const diameter = button.clientWidth
      if (!diameter) return
      const preferred = Math.min(maxSize, Math.max(12, diameter * .13))
      const fits = () => label.scrollWidth <= label.clientWidth + 1 && label.offsetHeight <= diameter * .62
      label.style.whiteSpace = 'nowrap'
      label.style.fontSize = preferred + 'px'
      if (fits()) return
      label.style.whiteSpace = 'normal'
      let size = preferred
      label.style.fontSize = size + 'px'
      while (!fits() && size > 1) label.style.fontSize = --size + 'px'
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(button)
    return () => observer.disconnect()
  }, [title, maxSize])
  return <span ref={ref} className="track-copy">{title}</span>
}

function TrackBubbles({ tracks, album }) {
  const discs = useMemo(() => {
    const rows = new Map()
    tracks.forEach((track, index) => {
      const disc = track.disc ?? /^(\d+)\./.exec(track.number)?.[1] ?? 1
      const song = track.entries ? track : library.songs.get(track.mbid)
      const plays = song?.entries.reduce((total, entry) => total + entry.times.length, 0) || 0
      if (!rows.has(disc)) rows.set(disc, [])
      rows.get(disc).push({ track, index, plays, guests: guestCredits(track, album) })
    })
    return [...rows]
  }, [tracks, album])
  const maxWeight = Math.max(1, ...discs.flatMap(([, items]) => items.map(item => Math.log1p(item.plays))))
  return discs.map(([disc, items]) => <TrackDisc key={disc} disc={disc} items={items} album={album}
    maxWeight={maxWeight} showDisc={discs.length > 1} />)
}

function TrackDisc({ disc, items, album, maxWeight, showDisc }) {
  const open = useOpenPage()
  const list = useRef(null)
  const [width, setWidth] = useState(0)
  const [pointed, setPointed] = useState(null)
  const [focused, setFocused] = useState(null)
  useLayoutEffect(() => {
    const row = list.current
    function measure() { if (row.clientWidth) setWidth(row.clientWidth) }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    return () => observer.disconnect()
  }, [])
  const weights = items.map(item => 1 + .85 * Math.log1p(item.plays) / maxWeight)
  const sum = weights.reduce((a, b) => a + b, 0)
  const compact = width < 550
  const active = compact ? null : pointed ?? focused
  const expansion = Math.max(.65, items.length / 18)
  const diameter = (weight, total) => compact ? Math.min(74, width / 3) * weight :
    Math.min(240, width * .23, weight * 122, width * weight / total)
  const peak = Math.max(...weights)
  const band = compact ? diameter(peak, sum) : diameter(peak + expansion, sum + expansion)
  return <div className="track-disc">
    {showDisc && <h3>Disc {disc}</h3>}
    <ol ref={list} className="track-list" data-wrap={compact || undefined} aria-label={'Disc ' + disc} style={{ '--track-band': band + 'px' }}>
      {width > 0 && items.map(({ track, guests, index, plays }, i) => {
        const page = track.entries ? songPage(track, album) : listedTrackPage(album, index, track.title)
        const rest = diameter(weights[i], sum)
        const size = active === null ? rest : diameter(weights[i] + (active === i ? expansion : 0), sum + expansion)
        return <li key={index} style={{ width: size + 'px', '--rest-diameter': rest + 'px', '--track-scale': size / rest }}
          onPointerEnter={event => { if (event.pointerType === 'mouse') setPointed(i) }} onPointerLeave={() => setPointed(null)}
          onFocus={() => setFocused(i)}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null) }}>
          <div className="track-seat">
            <button type="button" className="track-bubble track-pearl" data-page-id={page.id} data-zoom-id={page.id}
              title={[track.title, ...guests.map(g => g.name), plays + (plays === 1 ? ' play' : ' plays')].join(' · ')}
              onClick={event => open(page, event.currentTarget)}>
              <TrackLabel title={track.title} />
            </button>
          </div>
          <FeaturedArtists guests={guests} album={album} trackId={page.id} />
        </li>
      })}
    </ol>
  </div>
}

function ArtistBubble({ item, byline = false }) {
  const credit = item.artists?.length === 1 && item.artists[0]
  const artist = credit && library.artists.get(credit.id)
  const label = item.artists?.length > 1 ? 'Artists' : 'Artist'
  const preview = item.artist || item.artists?.map(person => person.name + (person.join || '')).join('')
  if (artist) {
    const page = artistPage(artist)
    return <DetailBubble label={label} page={page} person={{ name: artist.name, src: portraits[artist.id]?.src, zoomId: page.id }} />
  }
  return <DetailBubble label={label} preview={preview} person={byline ? { name: preview, zoomId: label } : undefined}><ArtistCredits item={item} /></DetailBubble>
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
  const byline = (album.artist || album.artists?.length > 0) ? <ArtistBubble item={album} byline /> : null
  const description = descriptions[album.id]
  return <DetailScene title={album.title} art={album.cover} square coverLayout byline={byline} overview={description?.text}
    inlineContent={<>{album.release ? <AlbumTracks album={album} /> : <PlayedTracks album={album} />}
      <ReadingBubbles owner={'album-' + album.id} /></>} />
}

function ArtistAlbums({ artist, zoomId }) {
  const albums = useMemo(() => [...artist.albums].filter(album => visibleAlbums.has(album.id) || soundtrackIndex.albums[album.id])
    .sort((a, b) => (b.recent || 0) - (a.recent || 0)), [artist])
  return <>
    <SphereHeading zoomId={zoomId} src={portraits[artist.id]?.src}>{artist.name}</SphereHeading>
    {albums.length ? <AlbumWall albums={albums} id={zoomId + '-albums'} /> : <p>No albums with cover art yet.</p>}
  </>
}

export function Music() {
  const albums = useMemo(() => [...visibleAlbums.values()].sort((a, b) => b.recent - a.recent), [])
  return <div id="music-albums">{albums.length ? <CoverGallery items={albums} aspect={1}><AlbumWall albums={albums} /></CoverGallery>
    : <p className="gallery-empty">No albums with cover art yet.</p>}</div>
}
