import { MovieBackdrop } from './movie-backdrop.jsx'
import { ReadingDeck } from './feed.jsx'
import { PauseIcon, PlayIcon } from '@phosphor-icons/react'
import { openSite, SitePopup } from './site-popup.jsx'
import albumReviews from './data/album-reviews.json'
import { PortraitPhoto } from './portrait-photo.jsx'
import { DetailScene } from './detail.jsx'
import { playSpan } from './album-wall.js'
import { CoverCard, CoverGallery, PosterWall } from './cover-gallery.jsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Status, useOpenPage, useResource } from './ui.jsx'
import { PersonPortrait } from './sphere-face.jsx'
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
// Albums for the reading feed, shaped like its films: the id doubles as the reading owner key.
export const feedAlbums = [...visibleAlbums.values()].map(album => ({
  id: 'album-' + album.id, title: album.title, byline: album.artist, poster: album.cover, square: true, plays: album.plays || 0,
  recent: album.recent || 0,
}))
const tracklists = new Map()
const portraits = files['./data/music-artist-portraits.json'] || {}

function tracklist(releaseId) {
  if (!releaseId) return Promise.reject(new Error('No release'))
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

function soundtrackPage(id) {
  const album = albumById(id)
  return album && albumPage(album)
}

function artistPage(artist, backdrop, id = 'artist-' + encodeURIComponent(artist.id)) {
  return { id, zoomId: id, bubbleDive: true, insetDive: true, label: artist.name,
    content: <ArtistAlbums artist={artist} zoomId={id} backdrop={backdrop} /> }
}

export function restoreMusicPage({ id, label }) {
  if (id.startsWith('album-') && !id.includes('/')) return soundtrackPage(id.slice(6))
  const feature = /^album-([^/]+)\/artist-(.+)$/.exec(id)
  if (feature) {
    const album = albumById(feature[1])
    return album && featurePage({ id: decodeURIComponent(feature[2]), name: label }, album)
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

function playedTracks(album) {
  return [...library.songs.values()].filter(song => song.entries.some(entry => entry.groupId === album.id))
    .sort((a, b) => b.recent - a.recent)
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

// A featured artist's own page if they're in your library; otherwise a page of just this album.
function featurePage(credit, album) {
  const key = credit.id || 'name:' + credit.name.toLowerCase()
  const artist = library.artists.get(key)
  return artist ? artistPage(artist, album.cover)
    : artistPage({ id: key, name: credit.name, albums: new Set([album]) }, album.cover, 'album-' + album.id + '/artist-' + encodeURIComponent(key))
}

// How many times each track was played, matched by recording id or by the played song itself.
function trackPlays(track) {
  const song = track.entries ? track : library.songs.get(track.mbid)
  return song?.entries.reduce((total, entry) => total + entry.times.length, 0) || 0
}

// One person in the column under the cover, like a film's director and cast.
function CreditRow({ name, src, page }) {
  const open = useOpenPage()
  const content = <PersonPortrait name={name} src={src} zoomId={page?.id} />
  return <li>{page ? <button className="person-link" onClick={e => open(page, e.currentTarget)}>{content}</button>
    : <span className="person-link">{content}</span>}</li>
}

// Under the cover: the album's artist, then everyone featured on its tracks.
function AlbumPeople({ album }) {
  const tracks = useTracklist(album.release).data || playedTracks(album)
  const credits = album.artists?.length ? album.artists : album.artist ? [{ name: album.artist }] : []
  const features = new Map(tracks.flatMap(track => guestCredits(track, album)).map(credit => [credit.id || credit.name.toLowerCase(), credit]))
  return <aside className="movie-people" aria-label="Album credits">
    {credits.length > 0 && <section><h3>{credits.length === 1 ? 'Artist' : 'Artists'}</h3><ul className="people-grid">
      {credits.map((credit, i) => {
        const artist = library.artists.get(credit.id)
        return <CreditRow key={credit.id || i} name={credit.name} src={portraits[credit.id]?.src}
          page={artist && artistPage(artist, album.cover)} />
      })}</ul></section>}
    {features.size > 0 && <section><h3>Features</h3><ul className="people-grid">
      {[...features.values()].map(credit => <CreditRow key={credit.id || credit.name}
        name={credit.name} src={portraits[credit.id]?.src} page={featurePage(credit, album)} />)}
    </ul></section>}
  </aside>
}

// One preview plays at a time, across every album page.
const player = new Audio()
const previewUrls = new Map()
function previewFor(artist, title) {
  const key = artist + '\n' + title
  if (!previewUrls.has(key)) previewUrls.set(key, fetch('/api/preview?' + new URLSearchParams({ artist, title }))
    .then(response => response.ok ? response.json() : {}).then(data => data.url || null).catch(() => null))
  return previewUrls.get(key)
}

function usePreview() {
  const [playing, setPlaying] = useState(null)
  const [missing, setMissing] = useState(() => new Set())
  useEffect(() => {
    const stop = () => setPlaying(null)
    player.addEventListener('ended', stop)
    player.addEventListener('pause', stop)
    return () => {
      player.removeEventListener('ended', stop)
      player.removeEventListener('pause', stop)
      if (!player.paused) player.pause()
    }
  }, [])
  async function toggle(key, artist, title) {
    if (playing === key) { player.pause(); return }
    setPlaying(key)
    const url = await previewFor(artist, title)
    if (!url) { setMissing(old => new Set(old).add(key)); setPlaying(null); return }
    player.src = url
    player.play().then(() => setPlaying(key)).catch(() => setPlaying(null))
  }
  return { playing, missing, toggle }
}

// The tracklist as a column of inset pills: number, title with anyone featured, how often you
// played it, and a button that plays a short preview.
function TrackTable({ tracks, album }) {
  const preview = usePreview()
  const discs = new Map()
  tracks.forEach(track => {
    const disc = String(track.disc ?? /^(\d+)\./.exec(track.number)?.[1] ?? 1)
    if (!discs.has(disc)) discs.set(disc, [])
    discs.get(disc).push(track)
  })
  const artist = album.artist || album.artists?.map(credit => credit.name).join(' ') || ''
  return <div className="track-table">{[...discs].map(([disc, rows]) => <section key={disc}>
    {discs.size > 1 && <h3>Disc {disc}</h3>}
    <ol>{rows.map((track, i) => {
      const plays = trackPlays(track)
      const guests = guestCredits(track, album)
      const key = disc + '/' + i
      const playing = preview.playing === key
      return <li key={key} data-playing={playing || undefined}>
        <button type="button" className="track-play" disabled={preview.missing.has(key)}
          aria-label={(playing ? 'Pause ' : 'Play a preview of ') + track.title}
          onClick={() => preview.toggle(key, artist, track.title)}>{playing ? <PauseIcon size={13} weight="fill" /> : <PlayIcon size={13} weight="fill" />}</button>
        <span className="track-number">{i + 1}</span>
        <span className="track-title">{track.title}{guests.length > 0 && <small> with {guests.map(guest => guest.name).join(', ')}</small>}</span>
        <span className="track-plays">{plays ? plays + (plays === 1 ? ' play' : ' plays') : ''}</span>
      </li>
    })}</ol>
  </section>)}</div>
}

function AlbumTrackTable({ album }) {
  const resource = useTracklist(album.release)
  if (!resource.data) return resource.error ? <TrackTable album={album} tracks={playedTracks(album)} />
    : <Status resource={resource} loading="Loading tracks…" error="Couldn’t load this tracklist." />
  const listed = new Set(resource.data.map(track => track.mbid))
  const extras = playedTracks(album).filter(song => !song.id || !listed.has(song.id))
  return <TrackTable album={album} tracks={[...resource.data, ...extras]} />
}

// Under the description: the album on Wikipedia, Rate Your Music and Pitchfork, in white.
function AlbumLinks({ album, revision }) {
  const [site, setSite] = useState(null)
  const artist = album.artist || album.artists?.map(credit => credit.name).join(' ') || ''
  const review = albumReviews[album.id]?.articles?.find(article => /pitchfork\.com\/reviews/.test(article.url))?.url
  const links = [
    revision && ['Wikipedia', 'W', 'https://en.wikipedia.org/wiki/Special:Redirect/revision/' + revision],
    ['Rate Your Music', <img src="/icons/rateyourmusic.png" alt="" width="22" height="22" />, 'https://rateyourmusic.com/search?searchtype=l&searchterm=' + encodeURIComponent(artist + ' ' + album.title)],
    ['Pitchfork', <img src="/icons/pitchfork.png" alt="" width="22" height="22" />, review || 'https://pitchfork.com/search/?query=' + encodeURIComponent(artist + ' ' + album.title)],
  ].filter(Boolean)
  return <>
    <div className="film-links album-links">{links.map(([name, mark, href]) =>
      <button key={name} type="button" className={'film-link' + (mark === 'W' ? ' wiki-mark' : '')} aria-label={name} title={name}
        onClick={() => openSite(href, setSite)}>{mark}</button>)}</div>
    {site && <SitePopup href={site} onClose={() => setSite(null)} />}
  </>
}

function Album({ album }) {
  const description = descriptions[album.id]
  return <DetailScene title={album.title} art={album.cover} square coverLayout overview={description?.text}
    asideContent={<AlbumPeople album={album} />}
    inlineContent={<div className="album-body"><AlbumLinks album={album} revision={description?.revision} /><AlbumTrackTable album={album} /><ReadingDeck movie={feedAlbums.find(item => item.id === 'album-' + album.id) || { id: 'album-' + album.id, title: album.title, poster: album.cover, square: true }} owner={'album-' + album.id} /></div>} />
}

// An artist's page sits on the album's backdrop like a film person's: small photo and name, then their albums.
function ArtistAlbums({ artist, zoomId, backdrop }) {
  const albums = useMemo(() => [...artist.albums].filter(album => visibleAlbums.has(album.id) || soundtrackIndex.albums[album.id])
    .sort((a, b) => (b.recent || 0) - (a.recent || 0)), [artist])
  return <div className="person-page artist-page">
    <MovieBackdrop poster={backdrop || albums[0]?.cover} active />
    <h2 className="grid-heading person-heading" tabIndex={-1} data-zoom-id={zoomId}>
      <PortraitPhoto src={portraits[artist.id]?.src} fallback={artist.name[0]} />
      <span>{artist.name}</span>
    </h2>
    {albums.length ? <PosterWall items={albums} Card={AlbumCover} spanOf={playSpan} cellWidth={260} className="artist-albums" id={zoomId + '-albums'} /> : <p>No albums with cover art yet.</p>}
  </div>
}

export function Music() {
  const albums = useMemo(() => [...visibleAlbums.values()].sort((a, b) => b.recent - a.recent), [])
  return <div id="music-albums">{albums.length ? <CoverGallery items={albums} aspect={1}><PosterWall items={albums} Card={AlbumCover} spanOf={playSpan} cellWidth={260} className="" /></CoverGallery>
    : <p className="gallery-empty">No albums with cover art yet.</p>}</div>
}
