import { useLayoutEffect, useRef } from 'react'
import { PortraitPhoto } from './portrait-photo.jsx'
import { createBubbleScene } from './sphere-studio.js'
import { passageAt } from './zoom-passage.js'

// Frame a single pearl inside the same clear shell as the article sections.
// Zoom the camera to the pearl, leaving the shell surface in front of the ink.
const faceRadius = .32

// Visible faces share a WebGL context and geometry. Their own canvases hold
// the last frame so scrolling a long cast list does not spin up render loops.
export function SphereFace({ label, subtitle, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const canvas = ref.current, host = canvas.parentElement
    let globe, mesh, dive, frame = 0, visible = false
    function draw() {
      frame = 0
      if (!visible || !mesh) return
      const size = Math.ceil(canvas.clientWidth * Math.min(devicePixelRatio, 2))
      if (!size) return
      if (dive) {
        const progress = dive.effect.getComputedTiming().progress
        const fade = passageAt(progress ?? 0).label
        mesh.material.userData.inscriptionFade.value = fade
        mesh.material.bumpScale = -.0035 * faceRadius * (1 - fade)
        if (progress === null) dive = null
        else schedule()
      }
      globe.draw(size)
      if (label) canvas.dataset.lettered = ''
      canvas.dataset.ready = ''
    }
    function schedule() { if (visible && !frame) frame = requestAnimationFrame(draw) }
    function show() {
      if (mesh) return
      globe = createBubbleScene(canvas, faceRadius)
      if (!globe) return
      mesh = globe.addPearl(faceRadius, label, subtitle)

    }
    function followDive(event) { dive = event.detail; schedule() }
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) { show(); schedule() }
    })
    visibility.observe(canvas)
    const resize = new ResizeObserver(schedule)
    resize.observe(canvas)
    host.addEventListener('sphere-dive', followDive)
    return () => {
      cancelAnimationFrame(frame)
      visibility.disconnect()
      resize.disconnect()
      host.removeEventListener('sphere-dive', followDive)
      delete canvas.dataset.lettered
      globe?.dispose()
    }
  }, [label, subtitle])
  return <><canvas className="sphere-face" ref={ref} aria-hidden="true" />{children}</>
}

export function PersonPortrait({ name, src, zoomId }) {
  const initials = name.trim().split(/\s+/).filter((_, i, words) => i === 0 || i === words.length - 1)
    .map(word => Array.from(word)[0]).join('')
  return <><span className="portrait" data-zoom-id={zoomId} aria-hidden="true">
    <PortraitPhoto key={src} src={src} fallback={initials} />
  </span><span className="person-name">{name}</span></>
}

export function SphereHeading({ children, zoomId, src }) {
  return <h2 tabIndex={-1} className="grid-heading sphere-heading" data-zoom-id={zoomId}>
    {src ? <><PortraitPhoto key={src} src={src} fallback={children[0]} />
      <span className="portrait-caption">{children}</span></> :
      <SphereFace label={children}><span className="bubble-label">{children}</span></SphereFace>}
  </h2>
}
