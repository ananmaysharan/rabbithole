import { Euler, Quaternion, Vector3, Vector4 } from 'three'
import { createBubbleScene, globeDistance as distance } from './sphere-studio.js'
const orientations = new WeakMap()
export function resetGlobeView(packed) { orientations.delete(packed) }
export function mountWikiGlobe(host, packed, rotatable) {
  const canvas = host.querySelector('canvas')
  const globe = createBubbleScene(canvas)
  if (!globe) return
  const buttons = host.querySelectorAll('.section-pearl')
  const pearls = packed.map(({ center, radius, section }, index) => {
    const neighbors = packed.filter(other => other.center !== center)
      .sort((a, b) => a.center.distanceToSquared(center) - b.center.distanceToSquared(center)).slice(0, 3)
    const occluders = neighbors.map(() => new Vector4())
    const mesh = globe.addPearl(radius, section.title, undefined, occluders)
    return { center, radius, mesh, neighbors, occluders, button: buttons[index] }
  })
  const orientation = rotatable ? orientations.get(packed) || new Quaternion() : new Quaternion()
  if (rotatable) orientations.set(packed, orientation)
  const position = new Vector3()
  const focal = Math.sqrt(distance ** 2 - 1) / 2
  let frame = 0, drag = null, suppressClick = false, returnMotion = null

  function draw() {
    frame = 0
    const size = Math.round(host.clientWidth * Math.min(devicePixelRatio, 2))
    if (!size) return
    if (returnMotion) {
      const progress = returnMotion.animation.effect.getComputedTiming().progress
      if (progress === null) returnMotion = null
      else orientation.identity().slerp(returnMotion.start, progress)
    }
    for (const pearl of pearls) {
      const { mesh, center, radius, button } = pearl
      mesh.position.copy(center).applyQuaternion(orientation)
      pearl.neighbors.forEach((other, i) => {
        position.copy(other.center).applyQuaternion(orientation)
        pearl.occluders[i].set(position.x, position.y, position.z - distance, other.radius)
      })
      const { x, y, z } = mesh.position
      const depth = distance - z, tangent = depth ** 2 - radius ** 2
      pearl.x = focal * x * depth / tangent
      pearl.y = focal * y * depth / tangent
      pearl.r = focal * radius / Math.sqrt(tangent)
      button.style.left = (50 + 100 * pearl.x) + '%'
      button.style.top = (50 - 100 * pearl.y) + '%'
      button.style.width = (200 * pearl.r) + '%'
      button.style.zIndex = String(1000 + Math.round(z * 900))
    }
    if (rotatable) for (const pearl of pearls) {
      const covered = pearls.some(front => front.mesh.position.z > pearl.mesh.position.z &&
        Math.hypot(front.x - pearl.x, front.y - pearl.y) < front.r)
      pearl.button.toggleAttribute('data-occluded', covered)
    }
    globe.draw(size)
    host.classList.add('wiki-rendered')
    if (returnMotion?.animation.playState === 'running') schedule()
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(draw) }
  const resize = new ResizeObserver(schedule)
  resize.observe(host)
  const events = new AbortController()
  const listen = (type, callback, capture = false) =>
    host.addEventListener(type, callback, { capture, signal: events.signal })
  if (rotatable) {
    listen('globe-return', e => {
      if (orientation.w > .99999) return
      returnMotion = { animation: e.detail, start: orientation.clone() }
      schedule()
    })
    listen('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return
      suppressClick = false
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, start: orientation.clone() }
    })
    listen('pointermove', e => {
      if (!drag || drag.id !== e.pointerId) return
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y
      if (!suppressClick && Math.hypot(dx, dy) < 5) return
      suppressClick = true
      host.setPointerCapture(e.pointerId)
      const radians = Math.PI / host.clientWidth
      orientation.setFromEuler(new Euler(dy * radians, dx * radians, 0, 'YXZ')).multiply(drag.start)
      schedule()
    })
    const release = () => { drag = null }
    listen('pointerup', release)
    listen('pointercancel', release)
    listen('pointerleave', () => { if (!suppressClick) release() })
    listen('click', e => {
      if (suppressClick && e.detail) { e.preventDefault(); e.stopPropagation() }
      suppressClick = false
    }, true)
    listen('focusin', e => {
      if (!e.target.matches(':focus-visible')) return
      const pearl = pearls.find(p => p.button === e.target)
      if (!pearl || !pearl.center.lengthSq()) return
      orientation.setFromUnitVectors(position.copy(pearl.center).normalize(), new Vector3(0, 0, 1))
      schedule()
    })
  }
  draw()
  return () => {
    resize.disconnect()
    events.abort()
    cancelAnimationFrame(frame)
    host.classList.remove('wiki-rendered')
    canvas.width = canvas.height = 1
    globe.dispose()
  }
}
