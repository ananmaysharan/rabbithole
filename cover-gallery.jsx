import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ratingSpan, tileAlbums, wallDefaults } from './album-wall.js'

import { createPortal } from 'react-dom'
import { CoverArtwork } from './cover-artwork.jsx'

const posterHover = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')

export function tiltPoster(event) {
  if (!posterHover.matches || event.pointerType === 'touch' || event.buttons) return
  const card = event.currentTarget
  const box = card.getBoundingClientRect()
  const x = (event.clientX - box.left) / box.width - .5
  const y = (event.clientY - box.top) / box.height - .5
  card.style.setProperty('--pitch', (-y * 7).toFixed(2) + 'deg')
  card.style.setProperty('--yaw', (x * 9).toFixed(2) + 'deg')
}

// React keeps ownership of the picture inside this stable portal. The movie
// page can move the portal host without remounting the image or its error state.
function MoviePoster({ src }) {
  const slot = useRef(null)
  const [surface] = useState(() => document.createElement('span'))
  useLayoutEffect(() => {
    surface.className = 'poster-surface'
    slot.current.append(surface)
    return () => surface.remove()
  }, [surface])
  return <span ref={slot} className="movie-poster-slot">
    {createPortal(<CoverArtwork src={src} />, surface)}
  </span>
}

export function CoverCard({ src, label, title, pageId, onClick, style, sharedPoster, titleText, tilt = true, ...events }) {
  return <button type="button" className={'grid-card gallery-cover' + (tilt ? ' tilting-cover' : '')} aria-label={label} title={titleText} data-title={title} data-page-id={pageId}
    {...events} style={style} onPointerMove={tilt ? tiltPoster : undefined} onClick={onClick}>
    {sharedPoster ? <MoviePoster src={src} /> : <CoverArtwork src={src} />}
  </button>
}

// Lay out each item once. Only the column transforms change when the wall resizes.
export function CoverGallery({ items, Card, aspect = 2 / 3, gutter, curved = false, children }) {
  const wall = useRef(null)
  const [columns, setColumns] = useState([])
  const drag = useRef(null)
  const dragged = useRef(false)

  useLayoutEffect(() => {
    const grid = wall.current
    if (!grid) return
    function measure() {
      const width = grid.clientWidth
      if (!width || !items.length) return
      const { gridTemplateColumns, columnGap } = getComputedStyle(grid)
      const tracks = gridTemplateColumns.split(' ').map(parseFloat).filter(size => size > 0)
      const step = tracks[0] + parseFloat(columnGap)
      const rowHeight = tracks[0] / aspect + parseFloat(columnGap)
      const visibleCount = tracks.length * Math.ceil(grid.parentElement.clientHeight / rowHeight)
      for (let i = 0; i < Math.min(visibleCount, grid.childElementCount); i++) {
        const img = grid.children[i].querySelector('img')
        if (img && img.loading !== 'eager') {
          img.loading = 'eager'
          img.decode().catch(() => {})
        }
      }
      if (!curved) return
      const radius = width / .78
      setColumns(tracks.map((_, column) => {
        const offset = (column - (tracks.length - 1) / 2) * step
        const angle = offset / radius
        const shift = radius * Math.sin(angle) - offset
        const depth = radius * (1 - Math.cos(angle))
        return { transform: `perspective(${Math.max(600, width * 1.3)}px) translateX(${shift}px) translateZ(${depth}px) rotateY(${-angle}rad)` }
      }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    return () => observer.disconnect()
  }, [items.length, aspect, gutter, curved])

  function pointerDown(event) {
    if (!event.isPrimary || event.button !== 0) return
    dragged.current = false
    if (event.pointerType !== 'mouse') return
    drag.current = { id: event.pointerId, y: event.clientY, scroll: event.currentTarget.scrollTop }
  }
  function pointerMove(event) {
    const start = drag.current
    if (!start || start.id !== event.pointerId || !event.buttons) return
    const delta = start.y - event.clientY
    if (!dragged.current && Math.abs(delta) < 5) return
    if (!dragged.current) {
      dragged.current = true
      event.currentTarget.setPointerCapture(start.id)
    }
    event.currentTarget.scrollTop = start.scroll + delta
  }

  return <div className="cover-gallery" tabIndex={0} role="region" aria-label="Cover gallery"
    onPointerDown={pointerDown} onPointerMove={pointerMove}
    onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
    onClickCapture={event => {
      if (event.detail && dragged.current) event.stopPropagation()
      dragged.current = false
    }} style={{ '--cover-aspect': aspect, '--gallery-gutter': gutter == null ? undefined : gutter + 'px' }}>
    {children || <div className="cover-grid" ref={wall}>{items.map((item, index) =>
      <Card key={item.id} item={item} style={curved ? columns[index % columns.length] : undefined} />)}</div>}
  </div>
}

// The skyline wall: covers packed edge to edge, each sized by how much you liked it. Posters
// (films, books) go by your rating, unrated ones keep the default size; albums pass playSpan.
export function PosterWall({ items, Card, spanOf = ratingSpan, cellWidth = 170, className = 'poster-wall', id }) {
  const wall = useRef(null)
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
  const layout = useMemo(() => tileAlbums(items, Math.max(4, columns + wallDefaults.extraColumns), wallDefaults, spanOf), [items, columns, spanOf])
  // A short list stays at a sensible size instead of filling the width.
  return <div ref={wall} id={id} className={'cover-grid album-wall ' + className}
    style={{ '--columns': layout.columns, '--rows': layout.rows, '--sleeve-inset': wallDefaults.gutter / 2 + 'px', maxWidth: items.length * cellWidth }}>
    {items.map((item, i) => {
      const { x, y, size } = layout.tiles[i]
      return <Card key={item.id} item={item} style={{
        gridColumn: (x + 1) + ' / span ' + size, gridRow: (y + 1) + ' / span ' + size,
      }} />
    })}
  </div>
}
