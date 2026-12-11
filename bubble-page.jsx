import { useLayoutEffect, useRef } from 'react'
import { apparentSize, enterDuration, exitDuration, passageAt } from './zoom-passage.js'
import './bubble-page.css'

// Zoom the already-painted parent and reveal its child through the selected sphere.
function animateDive(root, entry, reverse) {
  const face = entry.source
  const parent = face.closest('.spatial-detail, .bubble-stage, .page')
  if (reverse && entry.page.zoomId && parent.matches('.bubble-stage')) {
    face.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }
  const live = face.getBoundingClientRect()
  const rect = reverse && live.width ? live : entry.origin
  if (!rect?.width) return []
  const stage = root.getBoundingClientRect()
  const { width, height } = stage
  const parentRect = parent.getBoundingClientRect()
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
  const radius = Math.max(1, rect.width / 2)
  // Match by content identity, scoped to these two pages. A whole globe
  // carries its children with it, so never animate a nested match twice.
  const sources = new Map(Array.from(parent.querySelectorAll('[data-zoom-id]'), el => [el.dataset.zoomId, el]))
  const matches = []
  for (const element of root.querySelectorAll('[data-zoom-id]')) {
    const from = sources.get(element.dataset.zoomId)
    if (!from || matches.some(match => match.element.contains(element))) continue
    const start = from === face ? rect : from.getBoundingClientRect()
    const end = element.getBoundingClientRect()
    if (reverse && (end.bottom <= stage.top || end.top >= stage.bottom || end.right <= stage.left || end.left >= stage.right)) continue
    if (start.width && end.width) matches.push({ element, from, start, end, frames: [] })
  }
  const shared = matches.find(match => match.from === face)
  const endX = shared ? shared.end.left + shared.end.width / 2 : stage.left + width / 2
  const endY = shared ? shared.end.top + shared.end.height / 2 : stage.top + height / 2
  const rim = Math.hypot(Math.max(endX - stage.left, stage.right - endX), Math.max(endY - stage.top, stage.bottom - endY)) + 2
  // Keep a section's heading and prose on one plane throughout the return.
  const reader = shared?.element.matches('.sphere-heading') && root.querySelector('.wiki-reader')
  const body = root.querySelector('.bubble-page-body')
  const bodyRect = reader && body.getBoundingClientRect()
  const movingElements = reader ? [] : matches
  const zoom = [], aperture = [], interior = []
  for (let i = 0; i <= 40; i++) {
    const { camera: t, reveal, interiorScale } = passageAt(i / 40)
    const cx = x + (endX - x) * t, cy = y + (endY - y) * t
    const scale = apparentSize(1, shared ? shared.end.width / rect.width : rim / radius, t)
    const dx = cx - parentRect.left - (x - parentRect.left) * scale
    const dy = cy - parentRect.top - (y - parentRect.top) * scale
    zoom.push({ transform: `translate3d(${dx}px,${dy}px,0) scale(${scale})`, transformOrigin: '0 0' })
    const opening = { clipPath: `circle(${apparentSize(radius, rim, t)}px at ${cx - stage.left}px ${cy - stage.top}px)` }
    if (!shared) {
      opening.opacity = reveal
      interior.push({ transform: `translate3d(${cx - endX}px,${cy - endY}px,0) scale(${interiorScale})` })
    }
    if (reader) {
      const readerScale = apparentSize(rect.width / shared.end.width, 1, t)
      interior.push({
        transformOrigin: `${endX - bodyRect.left}px ${endY - bodyRect.top}px`,
        transform: `translate3d(${cx - endX}px,${cy - endY}px,0) scale(${readerScale})`,
      })
      opening.opacity = reveal
    }
    aperture.push(opening)
    for (const { start, end, frames } of movingElements) {
      const tx = (start.left + start.width / 2 - end.left - end.width / 2) * (1 - t)
      const ty = (start.top + start.height / 2 - end.top - end.height / 2) * (1 - t)
      frames.push({ transform: `translate3d(${tx}px,${ty}px,0) scale(${apparentSize(start.width / end.width, 1, t)})` })
    }
  }
  const timing = { duration: enterDuration, easing: 'linear', fill: 'both' }
  const animations = [
    root.animate(aperture, timing), parent.animate(zoom, timing),
    ...movingElements.map(({ element, frames }) => element.animate(frames, timing)),
  ]
  if (reader) animations.push(body.animate(interior, timing))
  if (!shared) {
    animations.push(root.querySelector('.bubble-viewport').animate(interior, timing))
    face.dispatchEvent(new CustomEvent('sphere-dive', { detail: animations[0] }))
  }
  if (reverse && shared?.element.matches('.wiki-globe')) {
    shared.element.dispatchEvent(new CustomEvent('globe-return', { detail: animations[0] }))
  }
  for (const animation of animations) {
    animation.pause()
    animation.currentTime = reverse ? enterDuration : 0
  }
  return animations
}

// Grow the child out of the row that was clicked, as a rounded rectangle, like a linked page
// growing from its pill in the feed. The page behind stays put; a shared portrait glides into place.
function animateInset(root, entry, reverse) {
  const trigger = entry.trigger?.isConnected ? entry.trigger : null
  const rect = trigger?.getBoundingClientRect().width ? trigger.getBoundingClientRect() : entry.origin
  if (!rect?.width) return []
  const stage = root.getBoundingClientRect()
  const parent = (trigger || entry.source)?.closest('.page')
  const top = rect.top - stage.top, left = rect.left - stage.left
  const right = stage.right - rect.right, bottom = stage.bottom - rect.bottom
  const radius = Math.min(rect.height / 2, 28)
  const timing = { duration: enterDuration, easing: 'cubic-bezier(.3,.8,.25,1)', fill: 'both' }
  const animations = [root.animate([
    { clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius}px)` },
    { clipPath: 'inset(0px 0px 0px 0px round 0px)' },
  ], timing)]
  const sources = new Map(Array.from(parent?.querySelectorAll('[data-zoom-id]') || [], el => [el.dataset.zoomId, el]))
  for (const element of root.querySelectorAll('[data-zoom-id]')) {
    const from = sources.get(element.dataset.zoomId)
    const start = from?.getBoundingClientRect(), end = element.getBoundingClientRect()
    if (!start?.width || !end.width) continue
    const dx = start.left + start.width / 2 - end.left - end.width / 2
    const dy = start.top + start.height / 2 - end.top - end.height / 2
    animations.push(element.animate([{ transform: `translate(${dx}px,${dy}px) scale(${start.width / end.width})` }, { transform: 'none' }], timing))
  }
  for (const animation of animations) {
    animation.pause()
    animation.currentTime = reverse ? enterDuration : 0
  }
  return animations
}

export function BubblePage({ children, passage, onEntered, onBack }) {
  const stage = useRef(null)
  const run = useRef(null)
  useLayoutEffect(() => {
    if (!passage) {
      run.current?.forEach(animation => animation.cancel())
      run.current = null
      return
    }
    const { entry, returning } = passage
    const finish = returning ? onBack : onEntered
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return }
    // The parent's Three.js labels project on its first frame after returning.
    const node = stage.current
    if (!returning && !run.current) node.style.visibility = 'hidden'
    const frame = requestAnimationFrame(() => {
      const animations = run.current ||= (entry.page.insetDive ? animateInset : animateDive)(stage.current, entry, returning)
      node.style.removeProperty('visibility')
      if (!animations.length) { finish(); return }
      animations[0].onfinish = finish
      for (const animation of animations) {
        animation.updatePlaybackRate(returning ? -enterDuration / exitDuration : 1)
        animation.play()
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      node.style.removeProperty('visibility')
      if (run.current?.length) run.current[0].onfinish = null
    }
  }, [passage, onEntered, onBack])
  useLayoutEffect(() => () => run.current?.forEach(animation => animation.cancel()), [])
  return <div ref={stage} className="bubble-stage" inert={Boolean(passage)}>
    <div className="bubble-viewport"><div className="bubble-page-body">{children}</div></div>
  </div>
}
