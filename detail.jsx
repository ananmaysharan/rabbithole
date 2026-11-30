import { Children, createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Artwork, DetailNavigation, Heading, useOpenPage } from './ui.jsx'
import { PersonPortrait, SphereFace, SphereHeading } from './sphere-face.jsx'
import { measureArtwork, mountDetailRoom } from './detail-room.js'
import { tiltPoster } from './cover-gallery.jsx'
import './detail.css'

const SelectedPanel = createContext(null)

export function restoreDetailPanel(parent, saved) {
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

function SharedMovieArtwork({ art, navigation }) {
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
    if (!settled || !image || !art || image.currentSrc === art || image.srcset) return
    let live = true
    const full = new Image()
    full.src = art
    full.decode().then(() => { if (live) image.srcset = art }).catch(() => {})
    return () => { live = false }
  }, [settled, art, entry])
  return <><span className="poster-dock" ref={target} />
    {standalone && <DetailArtwork art={art} preview={entry?.coverSrc} travelling={Boolean(navigation?.passage)} />}
  </>
}

export function DetailScene({ title, art, square, context, poster, showTitle, children }) {
  const bubbles = Children.toArray(children)
  const split = Math.ceil(bubbles.length / 2)
  const host = useRef(null)
  const room = useRef(null)
  const navigation = useContext(DetailNavigation)
  const selectedPanel = useContext(SelectedPanel)
  const active = navigation?.active && !selectedPanel
  useLayoutEffect(() => {
    if (!active) return
    room.current = mountDetailRoom(host.current, square)
    return () => { room.current?.dispose(); room.current = null }
  }, [active, art, square, bubbles.length])
  const passage = navigation?.passage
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
    room.current.travel(target, returning, finish, source)
  }, [passage, finish, navigation?.entry])
  if (selectedPanel) return <>{children}</>
  return <article className="detail-scene" ref={host}>
    <div className="detail-interior">
      <div className="detail-background" aria-hidden="true" />
      <div className="detail-world">
        <div className="detail-options">
          <div className="detail-orbit orbit-left">{bubbles.slice(0, split)}</div>
          <div className="detail-orbit orbit-right">{bubbles.slice(split)}</div>
        </div>
      </div>
    </div>
    <header className={showTitle ? "detail-center with-title" : "detail-center"}>
      <div className={'detail-art' + (square ? ' square' : '') + (poster ? ' tilting-cover' : '')}
        onPointerMove={poster ? tiltPoster : undefined}>
        {poster ? <SharedMovieArtwork art={art} navigation={navigation} /> :
          <DetailArtwork art={art} preview={navigation?.entry.coverSrc} travelling={Boolean(passage)} />}
      </div>
      <Heading>{title}</Heading>
      {context && <p>{context}</p>}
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
