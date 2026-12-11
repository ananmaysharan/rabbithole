import { Children, createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Artwork, DetailNavigation, Heading, useOpenPage } from './ui.jsx'
import { PersonPortrait, SphereFace, SphereHeading } from './sphere-face.jsx'
import { measureArtwork, mountDetailRoom } from './detail-room.js'
import { tiltPoster } from './cover-gallery.jsx'
import { MovieBackdrop } from './movie-backdrop.jsx'
import { CoverArtwork, isArchiveCover } from './cover-artwork.jsx'
import { AlbumOverview } from './album-overview.jsx'
import './detail.css'

const SelectedPanel = createContext(null)

export function restoreDetailPanel(parent, saved) {
  if (parent.id.startsWith('album-') && saved.label === 'Tracklist') return
  if (!parent.artDetail || saved.id !== parent.id + '/' + encodeURIComponent(saved.label)) return
  return { id: saved.id, label: saved.label, zoomId: saved.label, bubbleDive: true,
    content: <SelectedPanel.Provider value={saved.label}>{parent.content}</SelectedPanel.Provider> }
}

function DetailArtwork({ art, preview, travelling }) {
  const [decoded, setDecoded] = useState(null)
  useEffect(() => {
    if (travelling || !art || !preview || preview === art || decoded === art) return
    let active = true
    const full = new Image()
    full.src = art
    full.decode().then(() => { if (active) setDecoded(art) }).catch(() => {})
    return () => { active = false }
  }, [art, preview, decoded, travelling])
  const src = decoded === art ? art : preview || art
  return <Artwork src={src} fallback={preview} lazy={false} />
}

function SharedCoverArtwork({ art, navigation }) {
  const target = useRef(null)
  const [standalone, setStandalone] = useState(false)
  const entry = navigation?.entry
  const parentId = navigation?.parentId
  useLayoutEffect(() => {
    const parent = document.getElementById(parentId)
    // A restored history entry has no live trigger. Find its card in the
    // referring gallery, including galleries reached from a cast member.
    const card = entry?.source?.isConnected ? entry.source :
      entry && parent?.querySelector('[data-page-id="' + CSS.escape(entry.page.id) + '"]')
    const slot = card?.querySelector('.movie-poster-slot')
    const surface = slot?.querySelector('.poster-surface')
    setStandalone(!surface)
    if (!surface) return
    target.current.append(surface)
    return () => slot.append(surface)
  }, [entry, parentId])

  const settled = navigation?.active && !navigation.passage
  useEffect(() => {
    const image = target.current?.querySelector('img')
    if (!settled || !image || !art || isArchiveCover(art) || image.currentSrc === art || image.srcset) return
    let live = true
    const full = new Image()
    full.src = art
    full.decode().then(() => { if (live) image.srcset = art }).catch(() => {})
    return () => { live = false }
  }, [settled, art, entry])
  return <><span className="poster-dock" ref={target} />
    {standalone && (isArchiveCover(art) ? <CoverArtwork src={art} /> :
      <DetailArtwork art={art} preview={entry?.coverSrc} travelling={Boolean(navigation?.passage)} />)}
  </>
}

// The poster's flight between the movie wall and a film page.
const movieFlight = {
  durationMs: 690, burstMs: 210, zoomIn: 1.35, bend: 0.45,
  outwardTravel: 0.85, blurPx: 9, smear: 0.95, posterEase: 0.75,
}

export function DetailScene({ title, art, square, context, coverLayout, overview, byline, metadata, inlineContent, asideContent, children }) {
  const bubbles = Children.toArray(children)
  const split = Math.ceil(bubbles.length / 2)
  const host = useRef(null)
  const room = useRef(null)
  const navigation = useContext(DetailNavigation)
  const selectedPanel = useContext(SelectedPanel)
  const active = navigation?.active && !selectedPanel
  const passage = navigation?.passage
  const [openedMovie, setOpenedMovie] = useState(null)
  const fromMovieWall = navigation?.parentId === 'movies'
  const showDetail = !fromMovieWall || openedMovie === art || !passage
  useEffect(() => {
    if (fromMovieWall && active && !passage) setOpenedMovie(art)
  }, [fromMovieWall, active, passage, art])
  useLayoutEffect(() => {
    if (!active) return
    room.current = mountDetailRoom(host.current, square)
    return () => { room.current?.dispose(); room.current = null }
  }, [active, art, square, bubbles.length])
  const finish = passage?.returning ? navigation.finishBack : navigation?.finishEntry
  useLayoutEffect(() => {
    if (!passage || passage.entry.page.bubbleDive || passage.entry !== navigation?.entry) return
    if (!room.current) { finish(); return }
    const { entry, returning } = passage
    const source = passage.source || entry.source
    if (returning && passage.source) {
      const box = source.getBoundingClientRect()
      const view = (source.closest('.cover-gallery, .bubble-viewport') || document.documentElement).getBoundingClientRect()
      if (box.bottom <= view.top || box.top >= view.bottom) {
        source.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      }
    }
    const target = returning && source?.isConnected ? measureArtwork(source) : entry.artPose
    if (!target?.rect.width) { finish(); return }
    room.current.travel(target, returning, finish, source, movieFlight)
  }, [passage, finish, navigation?.entry])
  if (selectedPanel) return <>{byline}{children}</>
  return <article className={coverLayout ? 'detail-scene cover-detail' : 'detail-scene'} data-movie-ready={fromMovieWall && showDetail || undefined} data-square-cover={square || undefined} ref={host}>
    <div className="detail-interior">
      {coverLayout && art ? <MovieBackdrop poster={art} active={active && showDetail} /> : <div className="detail-background" aria-hidden="true" />}
      {coverLayout && <div className="cover-intro">
        <div className="cover-copy">
          <Heading>{title}</Heading>
          {byline && <div className="cover-byline">{byline}</div>}
          {overview && !square && <p>{overview}</p>}
          {metadata}
          {context && <small>{context}</small>}
        </div>
        {square && overview && <AlbumOverview text={overview} />}
      </div>}
      <div className="detail-world" data-has-aside={asideContent ? true : undefined}>
        {showDetail && asideContent}
        <div className="detail-options">
          {inlineContent}
          <div className="detail-orbit orbit-left">{showDetail && bubbles.slice(0, split)}</div>
          <div className="detail-orbit orbit-right">{showDetail && bubbles.slice(split)}</div>
        </div>
      </div>
    </div>
    <header className="detail-center">
      <div className={'detail-art' + (square ? ' square' : '') + (coverLayout ? ' tilting-cover' : '')}
        onPointerMove={coverLayout ? tiltPoster : undefined}>
        {coverLayout ? <SharedCoverArtwork art={art} navigation={navigation} /> : isArchiveCover(art) ? <CoverArtwork src={art} /> :
          <DetailArtwork art={art} preview={navigation?.entry.coverSrc} travelling={Boolean(passage)} />}
      </div>
      {!coverLayout && <Heading>{title}</Heading>}
      {!coverLayout && context && <p>{context}</p>}
    </header>
  </article>
}

export function DetailBubble({ label, preview, href, page, person, plain, children }) {
  const open = useOpenPage()
  const selectedPanel = useContext(SelectedPanel)
  if (selectedPanel) return selectedPanel === label ? <DetailPanel title={label} plain={plain}>{children}</DetailPanel> : null
  const face = person ? <PersonPortrait {...person} /> : <SphereFace label={label} subtitle={preview}>
    <strong>{label}</strong>{preview && <small>{preview}</small>}
  </SphereFace>
  if (href) return <a className="detail-bubble" href={href} target="_blank" rel="noopener noreferrer">{face}</a>
  if (!page && !children) return <div className="detail-bubble">{face}</div>
  return <button className={person ? "detail-bubble detail-person" : "detail-bubble"} data-zoom-id={person ? undefined : page?.artDetail ? page.id : label} type="button" onClick={event => {
    const button = event.currentTarget
    open((page?.artDetail ? { ...page, bubbleDive: true, zoomId: page.id } : page) || {
      bubbleDive: true, id: button.closest('.page').id + '/' + encodeURIComponent(label),
      label, zoomId: label,
      content: <DetailPanel title={label} plain={plain}>{children}</DetailPanel>,
    }, button)
  }}>{face}</button>
}

export function DetailPanel({ title, plain, children }) {
  if (plain) return <><SphereHeading zoomId={title}>{title}</SphereHeading>
    <article className="wiki-reader">{children}</article></>
  return <article className="detail-panel"><SphereHeading zoomId={title}>{title}</SphereHeading>{children}</article>
}
