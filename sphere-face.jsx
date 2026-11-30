import { useLayoutEffect, useRef } from 'react'
import { SRGBColorSpace, TextureLoader } from 'three'
import { createBubbleScene } from './sphere-studio.js'
import { passageAt } from './zoom-passage.js'

// Frame a single pearl inside the same clear shell as the article sections.
// Zoom the camera to the pearl, leaving the shell surface in front of the ink.
const faceRadius = .32

// Visible faces share a WebGL context and geometry. Their own canvases hold
// the last frame so scrolling a long cast list does not spin up render loops.
export function SphereFace({ src, label, subtitle, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const canvas = ref.current, host = canvas.parentElement
    let globe, mesh, texture, dive, frame = 0, visible = false, disposed = false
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
      if (src) texture = new TextureLoader().load(src, map => {
        if (disposed) return
        map.colorSpace = SRGBColorSpace
        const aspect = map.image.width / map.image.height
        map.repeat.set(Math.min(1, 1 / aspect), Math.min(1, aspect))
        map.offset.set((1 - map.repeat.x) * .5, (1 - map.repeat.y) * .68)
        mesh.material.defines = { ...mesh.material.defines, PEARL_PORTRAIT: 1 }
        canvas.dataset.portrait = ''
        mesh.material.map = map
        mesh.material.bumpMap = null
        mesh.material.needsUpdate = true
        schedule()
      }, undefined, () => {})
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
      disposed = true
      cancelAnimationFrame(frame)
      visibility.disconnect()
      resize.disconnect()
      host.removeEventListener('sphere-dive', followDive)
      delete canvas.dataset.lettered
      delete canvas.dataset.portrait
      texture?.dispose()
      globe?.dispose()
    }
  }, [src, label, subtitle])
  return <><canvas className="sphere-face" ref={ref} aria-hidden="true" />{children}</>
}

export function PersonPortrait({ name, src, zoomId }) {
  const initials = name.trim().split(/\s+/).filter((_, i, words) => i === 0 || i === words.length - 1)
    .map(word => Array.from(word)[0]).join('')
  return <><span className="portrait" data-zoom-id={zoomId} aria-hidden="true">
    <SphereFace src={src} label={initials}><span className="portrait-initials">{initials}</span></SphereFace>
  </span><span className="person-name">{name}</span></>
}

export function SphereHeading({ children, zoomId, src }) {
  return <h2 tabIndex={-1} className="grid-heading sphere-heading" data-zoom-id={zoomId}>
    <SphereFace src={src} label={src ? undefined : children}><span className={src ? 'portrait-caption' : 'bubble-label'}>{children}</span></SphereFace>
  </h2>
}
