import { apparentSize, enterDuration, passageAt } from './zoom-passage.js'
import { buildMovieFlight } from './movie-poster-flight.js'
import { PerspectiveCamera, Vector3 } from 'three'

// The gallery bends each card in perspective and applies hover tilt to its image.
// Flatten each local transform onto the image plane, as the browser does between
// these two elements, so the handoff preserves all four projected corners.
function planeTransform(element) {
  const value = getComputedStyle(element).transform
  const m = new DOMMatrix(value === 'none' ? undefined : value)
  return new DOMMatrix([m.m11, m.m12, 0, m.m14, m.m21, m.m22, 0, m.m24,
    0, 0, 1, 0, m.m41, m.m42, 0, m.m44])
}

export function measureArtwork(source) {
  const image = source.querySelector('img') || source
  const { width, height } = getComputedStyle(image)
  const matrix = planeTransform(source)
  if (source !== image) matrix.multiplySelf(planeTransform(image))
  return { rect: image.getBoundingClientRect(), width: parseFloat(width), height: parseFloat(height), matrix }
}

// Scaling the scrolling viewport also scales its backing tiles. On a Retina
// display those tiles can come back blank as the wall shrinks. Apply the same
// camera transform to the visible cards and leave the scroller at native size.
function zoomGallery(gallery, source, origin, timing) {
  const viewport = gallery.getBoundingClientRect()
  const grid = gallery.querySelector('.cover-grid')
  const gridBounds = grid.getBoundingClientRect()
  const fromX = origin.left + origin.width / 2
  const fromY = origin.top + origin.height / 2
  const panX = viewport.left + viewport.width / 2 - fromX
  const panY = viewport.top + viewport.height / 2 - fromY
  const fill = 1.01 * Math.max(viewport.width / origin.width, viewport.height / origin.height, 1)
  const path = Array.from({ length: 41 }, (_, i) => {
    const { camera } = passageAt(i / 40)
    return { scale: apparentSize(1, fill, camera), dx: panX * camera, dy: panY * camera }
  })
  const animations = []
  for (const card of grid.children) {
    if (card === source) continue
    const rect = card.getBoundingClientRect()
    if (rect.bottom < viewport.top || rect.top > viewport.bottom ||
        rect.right < viewport.left || rect.left > viewport.right) continue
    // Individual translate/scale precede the card's own perspective transform.
    const offsetX = gridBounds.left + card.offsetLeft + card.offsetWidth / 2 - fromX
    const offsetY = gridBounds.top + card.offsetTop + card.offsetHeight / 2 - fromY
    const frames = path.map(({ scale, dx, dy }) => ({
      translate: (dx + (scale - 1) * offsetX) + 'px ' + (dy + (scale - 1) * offsetY) + 'px',
      scale: String(scale),
    }))
    animations.push(card.animate(frames, timing))
  }
  return animations
}

export function mountDetailRoom(host, square) {
  const coverLayout = host.classList.contains('cover-detail')
  const world = host.querySelector('.detail-world')
  const interior = host.querySelector('.detail-interior')
  const center = host.querySelector('.detail-center')
  const options = host.querySelector('.detail-options')
  const cover = host.querySelector('.detail-art')
  const controls = [...host.querySelectorAll('.detail-bubble')]
  const distance = 4.65
  const camera = new PerspectiveCamera(40, 1, .05, 500)
  const wikiIndex = controls.findIndex(el => el.classList.contains('wiki-container'))
  // The room projects each control into place. SphereFace lights the glass in
  // the same local camera space at both ends of the page transition.
  const bubbles = controls.map(() => ({ position: new Vector3(), radius: 0 }))
  const point = new Vector3()
  let frame = 0, closed = false, animations = []
  let flightLayer = null
  let width = 0, height = 0, focal, baseWidth, baseHeight
  let lookX = 0, lookY = 0, targetX = 0, targetY = 0
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  host.classList.add('spatial-detail')

  function layout() {
    const w = host.clientWidth, h = host.clientHeight
    if (!w || !h || (w === width && h === height)) return
    width = w
    height = h
    if (coverLayout) {
      baseWidth = cover.offsetWidth
      baseHeight = cover.offsetHeight
      return
    }
    focal = height / (2 * Math.tan(camera.fov * Math.PI / 360))
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    const narrow = width < 600
    baseWidth = Math.min(width * (narrow ? .34 : .29), height * (square ? .32 : .245), square ? 244 : 192)
    baseHeight = baseWidth * (square ? 1 : 1.5)
    cover.style.width = baseWidth + 'px'
    cover.style.height = baseHeight + 'px'
    const columns = bubbles.length
    const ringX = Math.min(width * .355, 375)
    const ringY = Math.min(height * .32, 215)
    const diameter = Math.min(narrow ? width * .208 : width * .151, height * .225, 154,
      2 * Math.min(ringX, ringY) * Math.sin(Math.PI / Math.max(columns, 2)) * .9)
    bubbles.forEach((bubble, i) => {
      // Leave a clear sightline to the centered artwork.
      const leftCount = Math.ceil(columns / 2)
      const left = i < leftCount
      const sideCount = left ? leftCount : columns - leftCount
      const slot = left ? i : i - leftCount
      const arc = sideCount > 1 ? (slot / (sideCount - 1) - .5) * 1.86 : .13
      const angle = narrow ? i * Math.PI * 2 / columns - Math.PI / 2 : left ? Math.PI - arc : arc
      bubble.sideAxis = narrow && Math.abs(Math.sin(angle)) > Math.abs(Math.cos(angle)) ? 'y' : 'x'
      bubble.side = Math.sign(bubble.sideAxis === 'x' ? Math.cos(angle) : Math.sin(angle))
      const z = .52 * Math.sin(angle + .8) + .16 * Math.cos(2 * angle)
      const units = (distance - z) / focal
      const isWiki = i === wikiIndex
      const radius = diameter * (1 + z * .09) * (isWiki ? 1.8 : 1) / 2
      // Allow for the projected rim and the caption when the larger globe is near an edge.
      const orbitX = isWiki ? Math.min(ringX, width / 2 - radius * 1.12 - 12) : ringX
      const orbitY = isWiki ? Math.min(ringY, height / 2 - radius * 1.12 - 32) : ringY
      bubble.position.set(Math.cos(angle) * orbitX * units, -Math.sin(angle) * orbitY * units, z)
      bubble.radius = radius * units
    })
    draw()
  }

  function schedule() {
    if (!closed && !frame) frame = requestAnimationFrame(draw)
  }
  function draw() {
    frame = 0
    if (!width || !height || closed) return
    lookX += (targetX - lookX) * .2
    lookY += (targetY - lookY) * .2
    camera.position.set(lookX, lookY, distance)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    bubbles.forEach((bubble, i) => {
      const depth = -point.copy(bubble.position).applyMatrix4(camera.matrixWorldInverse).z
      point.copy(bubble.position).project(camera)
      const el = controls[i]
      // Enforce clearance after projection, including parallax and the tilted poster's rim.
      const horizontal = bubble.sideAxis === 'x'
      const gap = Math.min(18, width * .035)
      const edge = Math.min(10, width * .02)
      const posterHalf = (horizontal ? baseWidth : baseHeight) / 2
      const roomHalf = (horizontal ? width : height) / 2
      const apparentRadius = bubble.radius * focal / Math.sqrt(Math.max(.01, depth ** 2 - bubble.radius ** 2))
      const radius = Math.min(apparentRadius, (roomHalf - posterHalf - gap - edge) / 2,
        Math.min(width, height) / 2 - edge)
      const limitX = width / 2 - radius - edge, limitY = height / 2 - radius - edge
      let x = Math.max(-limitX, Math.min(limitX, point.x * width / 2))
      let y = Math.max(-limitY, Math.min(limitY, -point.y * height / 2))
      const clearance = posterHalf + gap + radius
      if (horizontal) x = bubble.side * Math.max(clearance, bubble.side * x)
      else y = bubble.side * Math.max(clearance, bubble.side * y)
      el.style.width = el.style.height = 2 * radius + 'px'
      el.style.left = width / 2 + x + 'px'
      el.style.top = height / 2 + y + 'px'
      el.style.zIndex = String(Math.max(1, Math.round(100 - depth * 5)))
    })
    if (!animations.length && Math.abs(targetX - lookX) + Math.abs(targetY - lookY) > .0005) schedule()
  }

  function stopAnimations() {
    for (const animation of animations) {
      animation.onfinish = null
      animation.cancel()
    }
    animations = []
    flightLayer?.remove()
    flightLayer = null
    host.classList.remove('art-in-flight')
    options.inert = false
  }

  function parallax(event) {
    if (animations.length || reduced.matches || event.pointerType === 'touch') return
    targetX = (event.clientX / width - .5) * .36
    targetY = (.5 - event.clientY / height) * .20
    schedule()
  }
  function resetLook() { if (!animations.length) { targetX = targetY = 0; schedule() } }
  const observer = new ResizeObserver(layout)
  observer.observe(host)
  if (!coverLayout) {
    host.addEventListener('pointermove', parallax)
    host.addEventListener('pointerleave', resetLook)
  }
  layout()
  return {
    travel(pose, reverse, done, source, movieFlight) {
      if (reduced.matches || !width) { stopAnimations(); done(); return }
      if (!animations.length) {
        options.inert = true
        host.classList.add('art-in-flight')
        const { rect } = pose
        const gallery = source?.closest('.cover-gallery')
        const flight = coverLayout && source?.closest('#movies, #music') && gallery && movieFlight
        const timing = { duration: flight ? flight.durationMs : enterDuration, fill: 'both' }
        if (flight) {
          const burst = buildMovieFlight(host, gallery, source, rect, flight, timing)
          flightLayer = burst.layer
          animations = burst.animations
        } else {
          const scaleX = pose.width / baseWidth, scaleY = pose.height / baseHeight
          const startPose = pose.matrix.scale(scaleX, scaleY).toString()
          // Perspective moves the visual midpoint of an outer-column card.
          // Measure its projected bounds before paint and anchor those to the source.
          center.style.transform = startPose
          const projected = cover.getBoundingClientRect()
          center.style.transform = ''
          const dx = rect.left - projected.left, dy = rect.top - projected.top
          const start = `translate3d(${dx}px, ${dy}px, 0) ${startPose}`
          const end = 'translate3d(0,0,0) matrix(1,0,0,1,0,0)'
          animations = [center.animate([
            { transform: start, easing: 'cubic-bezier(.333333,0,.666667,1)' },
            { transform: end },
          ], timing)]
          if (gallery) animations.push(...zoomGallery(gallery, source, rect, timing))
          const reveals = [], worldFrames = []
          for (let i = 0; i <= 40; i++) {
            const { reveal, interiorScale } = passageAt(i / 40)
            reveals.push({ opacity: reveal })
            worldFrames.push({ transform: `scale(${interiorScale})` })
          }
          animations.push(interior.animate(reveals, timing), world.animate(worldFrames, timing))
        }
        for (const animation of animations) {
          animation.pause()
          animation.currentTime = reverse ? timing.duration : 0
        }
      }
      animations[0].onfinish = () => {
        if (closed) return
        if (!reverse) stopAnimations()
        done()
      }
      // Reversing in flight keeps the current position on the same playhead.
      for (const animation of animations) {
        animation.updatePlaybackRate(reverse ? -1 : 1)
        animation.play()
      }
    },
    dispose() {
      closed = true
      stopAnimations()
      cancelAnimationFrame(frame)
      observer.disconnect()
      host.removeEventListener('pointermove', parallax)
      host.removeEventListener('pointerleave', resetLook)
      host.classList.remove('spatial-detail')
      for (const el of [options, cover, ...controls]) el.removeAttribute('style')
      options.inert = false
    },
  }
}
