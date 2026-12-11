import { apparentSize, enterDuration, exitDuration, passageAt } from './zoom-passage.js'
import { Vector3, Vector4 } from 'three'
import { createBubbleScene, globeDistance as cameraDistance } from './sphere-studio.js'

const viewSize = 2.32

// Align the HTML with the apparent centre and size of each perspective sphere.
function projectBubble(body) {
  const depth = cameraDistance - body.center.z
  const tangent = depth * depth - body.radius ** 2
  const scale = cameraDistance / viewSize
  body.x = 0.5 + scale * body.center.x * depth / tangent
  body.y = 0.5 - scale * body.center.y * depth / tangent
  body.r = scale * body.radius / Math.sqrt(tangent)
  body.distance = tangent + body.center.x ** 2 + body.center.y ** 2
}

function makeScene(canvas, bubbles) {
  const globe = createBubbleScene(canvas, 1, true, false)
  if (!globe) throw new Error('Bubble renderer unavailable')
  const { camera } = globe
  let pixelWidth = 0, pixelHeight = 0, painted = false
  for (const bubble of bubbles) {
    bubble.occluders = bubble.neighbors.map(() => new Vector4())
    const labelSize = Math.min(.53, .081 / bubble.radius)
    bubble.mesh = globe.addPearl(bubble.radius, bubble.caption.textContent, null, bubble.occluders, labelSize, 400)
  }
  return {
    software: globe.software,
    dispose: globe.dispose,
    resize(width, height, stageWidth, dpr) {
      const viewHeight = viewSize * height / stageWidth
      camera.aspect = width / height
      camera.fov = 2 * Math.atan(viewHeight / (2 * cameraDistance)) * 180 / Math.PI
      camera.updateProjectionMatrix()
      if (pixelWidth !== Math.round(width * dpr) || pixelHeight !== Math.round(height * dpr)) painted = false
      pixelWidth = Math.round(width * dpr)
      pixelHeight = Math.round(height * dpr)
    },
    enter(body, center, fade, t) {
      const material = body.mesh.material
      material.userData.inscriptionFade.value = fade
      material.bumpScale = -0.0035 * body.radius * (1 - fade)
      // Frame the selected surface by its apparent size. Its silhouette reaches
      // the screen corners before the white gallery takes over the view.
      const focal = canvas.clientHeight / (2 * Math.tan(camera.fov * Math.PI / 360))
      const rim = Math.hypot(canvas.clientWidth, canvas.clientHeight) / 2 + 2
      const initialDepth = cameraDistance - center.z
      const startRadius = body.radius * focal / Math.sqrt(initialDepth ** 2 - body.radius ** 2)
      const apparentRadius = apparentSize(startRadius, rim, t)
      const distance = body.radius * Math.hypot(1, focal / apparentRadius)
      const align = 1 - (1 - t) * distance / initialDepth
      camera.position.set(center.x * align, center.y * align, center.z + distance)
      return {
        radius: apparentRadius,
        x: canvas.clientWidth / 2 + focal * (center.x - camera.position.x) / distance,
        y: canvas.clientHeight / 2 - focal * (center.y - camera.position.y) / distance,
      }
    },
    resetCamera(body) {
      body.mesh.material.userData.inscriptionFade.value = 0
      body.mesh.material.bumpScale = -0.0035 * body.radius
      camera.position.set(0, 0, cameraDistance)
      if (!globe.software) painted = false
    },
    get painted() { return painted },
    render() {
      for (const bubble of bubbles) {
        bubble.mesh.position.copy(bubble.center)
      }
      for (const bubble of bubbles) {
        bubble.neighbors.forEach(({ mesh }, i) => {
          const { x, y, z } = mesh.position
          bubble.occluders[i].set(x - camera.position.x, y - camera.position.y, z - camera.position.z, mesh.scale.x)
        })
      }
      globe.draw(pixelWidth, pixelHeight)
      painted = true
    },
  }
}

// Keep the expensive glass frame still on a software GPU. Let the incoming
// gallery expand from the selected pearl as its contents come into focus.
function compositeTravel(canvas, gallery, start) {
  const bounds = canvas.getBoundingClientRect()
  const origin = `${bounds.left + start.x}px ${bounds.top + start.y}px`
  const timing = { duration: enterDuration, fill: 'both' }
  const opening = []
  for (let i = 0; i <= 40; i++) {
    const { camera, label, reveal } = passageAt(i / 40)
    opening.push({ transformOrigin: origin, transform: `scale(${.86 + .14 * camera})`,
      opacity: Math.max(reveal, label * .7) })
  }
  return gallery.animate(opening, timing)
}

export function drawBubbleMap(stage, buttons, openCategory) {
  const listeners = new AbortController()
  function listen(element, type, handler, capture = false) {
    element.addEventListener(type, handler, { signal: listeners.signal, capture })
  }
  // Movies and Music touch along a diagonal axis, centred on the stage.
  const axis = new Vector3(.84, -.30, .38).normalize()
  const layout = [
    { center: axis.clone().multiplyScalar(-.43), radius: .48 },
    { center: axis.clone().multiplyScalar(.48), radius: .43 },
  ]
  const bubbles = buttons.map((button, i) => {
    const { center, radius } = layout[i % layout.length]
    return { button, caption: button.querySelector('.bubble-caption'), center: center.clone(), radius }
  })
  for (const body of bubbles) body.neighbors = bubbles.filter(other => other !== body)
  const viewport = stage.parentElement
  const canvas = viewport.querySelector('.bubble-scene')
  const labels = stage.querySelector('.bubble-labels')
  const ctx = labels.getContext('2d')
  let scene
  try {
    scene = makeScene(canvas, bubbles)
    stage.classList.add('bubble-rendered')
  } catch {
    stage.classList.add('bubble-fallback')
  }
  let native = !!ctx?.drawElementImage && !!labels.updateElementGeometry && !!labels.requestPaint
  let width = 0, frame = 0
  let drag = null
  let inPassage = false
  function overlay() {
    native = false
    labels.hidden = true
    for (const { button } of bubbles) stage.append(button)
  }
  if (!native || !scene) overlay()

  const backToFront = [...bubbles]
  function positionLabels() {
    for (const [order, { button, x, y, r }] of backToFront.entries()) {
      button.style.zIndex = String(order + 1)
      const diameter = 2 * r * width
      button.style.width = button.style.height = diameter + 'px'
      button.style.fontSize = Math.min(17, Math.max(10, diameter / 4.6)) + 'px'
      if (!native) {
        button.style.left = (x - r) * width + 'px'
        button.style.top = (y - r) * width + 'px'
      }
    }
  }
  if (native) labels.onpaint = () => {
    if (!native || !width) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, labels.width, labels.height)
    ctx.scale(labels.width / width, labels.height / width)
    try {
      for (const { button, x, y, r } of backToFront) ctx.drawElementImage(button, (x - r) * width, (y - r) * width, 2 * r * width, 2 * r * width)
    } catch { overlay(); positionLabels() }
  }
  function draw() {
    frame = 0
    if (inPassage || !width || !stage.getClientRects().length) return
    scene?.render()
    for (const bubble of bubbles) projectBubble(bubble)
    backToFront.sort((a, b) => b.distance - a.distance)
    positionLabels()
    if (native) labels.requestPaint()
  }
  function schedule() {
    if (!listeners.signal.aborted && !frame) frame = requestAnimationFrame(draw)
  }
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, scene?.software ? 1 : 2)
    width = stage.getBoundingClientRect().width
    if (!width) return
    scene?.resize(viewport.clientWidth, viewport.clientHeight, width, dpr)
    if (native) labels.width = labels.height = Math.round(width * dpr)
    schedule()
  }
  let flight = null

  function clearFlight() {
    if (!flight) return
    cancelAnimationFrame(flight.frame)
    if (flight.animation) {
      flight.animation.onfinish = null
      flight.animation.cancel()
    }
    scene.resetCamera(flight.body)
    flight.gallery.classList.remove('in-passage')
    for (const name of ['--orb-center', '--orb-opening', '--poster-opacity', '--poster-scale']) {
      flight.gallery.style.removeProperty(name)
    }
    flight = null
    inPassage = false
    schedule()
  }

  function travel(id, returning, finish) {
    const body = bubbles.find(item => item.button.dataset.page === id)
    if (!scene || !body || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      clearFlight()
      finish()
      return
    }
    const gallery = document.getElementById(id)
    if (flight && flight.body !== body) clearFlight()
    if (!flight) {
      resize()
      inPassage = true
      flight = { body, gallery, center: body.center.clone(), progress: returning ? 1 : 0 }
      gallery.classList.add('in-passage')
      if (scene.software) {
        const start = scene.enter(body, flight.center, 0, 0)
        if (!scene.painted) scene.render()
        flight.animation = compositeTravel(canvas, gallery, start)
        flight.animation.currentTime = returning ? enterDuration : 0
      }
    }
    if (flight.animation) {
      flight.animation.onfinish = finish
      flight.animation.updatePlaybackRate(returning ? -enterDuration / exitDuration : 1)
      flight.animation.play()
      return
    }
    cancelAnimationFrame(flight.frame)
    const from = flight.progress
    const duration = returning ? exitDuration : enterDuration
    const start = performance.now()

    function sample(progress) {
      flight.progress = progress
      const { camera, label, reveal, interiorScale } = passageAt(progress)
      const orb = scene.enter(body, flight.center, label, camera)
      const bounds = canvas.getBoundingClientRect()
      const origin = (bounds.left + orb.x) + 'px ' + (bounds.top + orb.y) + 'px'
      gallery.style.setProperty('--orb-center', origin)
      gallery.style.setProperty('--orb-opening', 'circle(' + orb.radius + 'px at ' + origin + ')')
      gallery.style.setProperty('--poster-opacity', reveal)
      gallery.style.setProperty('--poster-scale', interiorScale)
      scene.render()
    }
    function advance(now) {
      const elapsed = Math.max(0, now - start) / duration
      const progress = returning ? Math.max(0, from - elapsed) : Math.min(1, from + elapsed)
      sample(progress)
      if (progress === (returning ? 0 : 1)) finish()
      else flight.frame = requestAnimationFrame(advance)
    }
    sample(from)
    flight.frame = requestAnimationFrame(advance)
  }

  const verticalAxis = new Vector3(0, 1, 0)
  const radiansPerPixel = Math.PI / 900
  let suppressClick = null
  for (const body of bubbles) {
    const button = body.button
    listen(button, 'pointerdown', event => {
      if (drag || event.button !== 0 || !event.isPrimary) return
      suppressClick = null
      // Tilt in the grabbed bubble’s meridian so a vertical drag changes its height.
      const tiltAxis = new Vector3(body.center.z, 0, -body.center.x)
      if (tiltAxis.lengthSq() < 1e-8) tiltAxis.set(1, 0, 0)
      drag = { body, id: event.pointerId, startX: event.clientX, startY: event.clientY,
        tiltAxis: tiltAxis.normalize(), yawDirection: body.center.z < 0 ? -1 : 1,
        centers: bubbles.map(other => other.center.clone()), active: false }
      button.setPointerCapture(event.pointerId)
    })
    listen(button, 'pointermove', event => {
      if (drag?.id !== event.pointerId || drag.body !== body) return
      const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY
      if (!drag.active && Math.hypot(dx, dy) < 5) return
      drag.active = true
      button.classList.add('dragging')
      const tilt = dy * radiansPerPixel
      const yaw = dx * radiansPerPixel * drag.yawDirection
      bubbles.forEach((other, i) => {
        other.center.copy(drag.centers[i])
          .applyAxisAngle(drag.tiltAxis, tilt)
          .applyAxisAngle(verticalAxis, yaw)
      })
      schedule()
    })
    function release(event) {
      if (drag?.id !== event.pointerId || drag.body !== body) return
      if (drag.active) suppressClick = body
      drag = null
      button.classList.remove('dragging')
      schedule()
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(button, type, release)
    listen(button, 'click', () => { if (!inPassage) openCategory(button) })
    listen(button, 'click', event => {
      if (suppressClick === body && event.detail !== 0) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
      suppressClick = null
    }, true)
  }
  const observer = new ResizeObserver(resize)
  observer.observe(stage)
  observer.observe(viewport)
  resize()
  return { travel, clearFlight, dispose() {
    clearFlight()
    listeners.abort()
    observer.disconnect()
    cancelAnimationFrame(frame)
    labels.onpaint = null
    labels.hidden = false
    for (const button of buttons) labels.append(button)
    stage.classList.remove('bubble-rendered', 'bubble-fallback')
    scene?.dispose()
  } }
}
