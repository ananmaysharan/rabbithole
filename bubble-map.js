import { apparentSize, enterDuration, exitDuration, passageAt } from './zoom-passage.js'
import { createMapRoom } from './map-room.js'
import { innerRadius, settleBubbles, stepBubbles, stepTime } from './bubble-physics.js'
import { hierarchy, pack } from 'd3-hierarchy'
import { Quaternion, Vector3, Vector4 } from 'three'
import { createBubbleScene, globeDistance as cameraDistance } from './sphere-studio.js'

const viewSize = 2.32

// Align the HTML with the apparent centre and size of each perspective sphere.
function projectBubble(body, shellOffset) {
  const depth = cameraDistance - body.center.z
  const tangent = depth * depth - body.radius ** 2
  const scale = cameraDistance / viewSize
  body.x = 0.5 + scale * (body.center.x + shellOffset.x) * depth / tangent
  body.y = 0.5 - scale * (body.center.y + shellOffset.y) * depth / tangent
  body.r = scale * body.radius / Math.sqrt(tangent)
  body.distance = tangent + (body.center.x + shellOffset.x) ** 2 + (body.center.y + shellOffset.y) ** 2
}

function makeScene(canvas, bubbles, shellOffset) {
  const globe = createBubbleScene(canvas, 1, true)
  if (!globe) throw new Error('Bubble renderer unavailable')
  const { scene, camera, group } = globe
  const room = createMapRoom(shellOffset)
  scene.add(room.mesh)
  let pixelWidth = 0, pixelHeight = 0, painted = false
  for (const bubble of bubbles) {
    bubble.neighbors = bubbles.filter(other => other !== bubble)
    bubble.occluders = bubble.neighbors.map(() => new Vector4())
    const labelSize = Math.min(.53, .081 / bubble.radius)
    bubble.mesh = globe.addPearl(bubble.radius, bubble.caption.textContent, null, bubble.occluders, labelSize)
  }
  return {
    software: globe.software,
    dispose() {
      globe.dispose()
      room.mesh.geometry.dispose()
      room.mesh.material.dispose()
    },
    resize(width, height, stageWidth, dpr) {
      const viewHeight = viewSize * height / stageWidth
      camera.aspect = width / height
      camera.fov = 2 * Math.atan(viewHeight / (2 * cameraDistance)) * 180 / Math.PI
      camera.updateProjectionMatrix()
      room.resize(viewHeight * camera.aspect, viewHeight, cameraDistance)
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
      group.position.copy(shellOffset)
      for (const bubble of bubbles) {
        bubble.mesh.position.copy(bubble.center)
      }
      for (const bubble of bubbles) {
        bubble.neighbors.forEach(({ mesh }, i) => {
          const { x, y, z } = mesh.position
          bubble.occluders[i].set(x + shellOffset.x - camera.position.x, y + shellOffset.y - camera.position.y, z - camera.position.z, mesh.scale.x)
        })
      }
      globe.draw(pixelWidth, pixelHeight)
      painted = true
    },
  }
}

// Keep the expensive glass frame still on a software GPU. Let the incoming
// gallery expand from the selected pearl as its contents come into focus.
function compositeTravel(canvas, gallery, back, start) {
  const bounds = canvas.getBoundingClientRect()
  const origin = `${bounds.left + start.x}px ${bounds.top + start.y}px`
  const timing = { duration: enterDuration, fill: 'both' }
  const opening = [], arrow = []
  for (let i = 0; i <= 40; i++) {
    const { camera, label, reveal, back: opacity } = passageAt(i / 40)
    opening.push({ transformOrigin: origin, transform: `scale(${.86 + .14 * camera})`,
      opacity: Math.max(reveal, label * .7) })
    arrow.push({ opacity })
  }
  return [gallery.animate(opening, timing), back.animate(arrow, timing)]
}

export function drawBubbleMap(stage, buttons, openCategory) {
  const listeners = new AbortController()
  function listen(element, type, handler, capture = false) {
    element.addEventListener(type, handler, { signal: listeners.signal, capture })
  }
  const root = hierarchy({ children: buttons.map(button => ({ key: button.dataset.page, button })) })
    .count()
  const bubbles = pack().size([2, 2]).padding(0.17)(root).leaves().map(({ data, x, y, r }) => {
    const radius = r * innerRadius
    const depth = { movies: -0.03, music: 0.03 }
    const center = new Vector3(x - 1, 1 - y, depth[data.key] ?? 0)
    center.clampLength(0, innerRadius - radius)
    return { button: data.button, caption: data.button.querySelector('.bubble-caption'), center, radius, inverseMass: 1 / radius ** 3,
      velocity: new Vector3(), previous: center.clone() }
  })
  // Open the map with the balls already resting in the bowl.
  settleBubbles(bubbles)
  // View the settled pile at a slight angle so the smaller glass shells overlap
  // in depth while their inscriptions remain individually visible.
  const vertical = new Vector3(0, 1, 0)
  for (const body of bubbles) body.center.applyAxisAngle(vertical, -0.18)
  const viewport = stage.parentElement
  const canvas = viewport.querySelector('.bubble-scene')
  const labels = stage.querySelector('.bubble-labels')
  const ctx = labels.getContext('2d')
  const shellOffset = new Vector3()
  const shellTarget = new Vector3()
  const shellVelocity = new Vector3()
  const springForce = new Vector3()
  let scene
  try {
    scene = makeScene(canvas, bubbles, shellOffset)
    stage.classList.add('bubble-rendered')
  } catch {
    stage.classList.add('bubble-fallback')
  }
  let native = !!ctx?.drawElementImage && !!labels.updateElementGeometry && !!labels.requestPaint
  let width = 0, frame = 0
  let drag = null, moving = false, quiet = 0, lastFrame = 0, accumulator = 0
  const target = new Vector3()
  const rotation = new Quaternion()
  const spin = new Vector3()
  const rotationAxis = new Vector3()
  let turn = null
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
  function draw(now) {
    frame = 0
    if (inPassage) return
    if (!width || !stage.getClientRects().length) { lastFrame = 0; return }
    const needsRender = moving || !scene?.painted
    if (moving) {
      accumulator += lastFrame ? Math.min((now - lastFrame) / 1000, 0.05) : stepTime
      while (accumulator >= stepTime) {
        if (!turn || now - turn.time > 40) spin.multiplyScalar(Math.exp(-(turn ? 32 : 2.7) * stepTime))
        if (spin.lengthSq() < 0.002 ** 2) spin.set(0, 0, 0)
        springForce.subVectors(shellTarget, shellOffset).multiplyScalar(360)
        shellVelocity.addScaledVector(springForce, stepTime).multiplyScalar(Math.exp(-26 * stepTime))
        shellOffset.addScaledVector(shellVelocity, stepTime)
        const speed = stepBubbles(bubbles, drag?.active ? drag.body : null, target, spin.lengthSq() ? spin : null)
        quiet = speed < 0.006 ? quiet + 1 : 0
        accumulator -= stepTime
      }
      const springAtRest = shellOffset.distanceToSquared(shellTarget) < 1e-8 && shellVelocity.lengthSq() < 1e-6
      if (springAtRest) {
        shellOffset.copy(shellTarget)
        shellVelocity.set(0, 0, 0)
      }
      moving = !springAtRest || !!drag?.active || !!turn || spin.lengthSq() > 0 || quiet < 24
    }
    lastFrame = moving ? now : 0
    if (needsRender) scene?.render()
    for (const bubble of bubbles) projectBubble(bubble, shellOffset)
    backToFront.sort((a, b) => b.distance - a.distance)
    positionLabels()
    if (native) labels.requestPaint()
    if (moving) schedule()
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
  function trackball(event) {
    const box = stage.getBoundingClientRect()
    const radius = width * cameraDistance / (viewSize * Math.sqrt(cameraDistance ** 2 - 1))
    const x = (event.clientX - box.left - width / 2 - shellOffset.x * width / viewSize) / radius
    const y = (box.top + width / 2 - event.clientY - shellOffset.y * width / viewSize) / radius
    return new Vector3(x, y, Math.sqrt(Math.max(0, 1 - x*x - y*y))).normalize()
  }
  listen(stage, 'pointerdown', event => {
    if (turn || drag || event.button !== 0 || !event.isPrimary || event.target.closest('.category')) return
    const point = trackball(event)
    if (point.z <= 0) return
    turn = { id: event.pointerId, point, time: performance.now(),
      startX: event.clientX, startY: event.clientY, origin: shellOffset.clone() }
    shellTarget.copy(shellOffset)
    spin.set(0, 0, 0)
    stage.setPointerCapture(event.pointerId)
    stage.classList.add('turning')
    moving = true
    schedule()
  })
  listen(stage, 'pointermove', event => {
    if (turn?.id !== event.pointerId) return
    const point = trackball(event)
    // Resist long pulls smoothly, with a maximum travel of 12% of the orb radius.
    const dx = (event.clientX - turn.startX) * viewSize / width
    const dy = (turn.startY - event.clientY) * viewSize / width
    shellTarget.set(dx, dy, 0).multiplyScalar(0.12 / (0.30 + Math.hypot(dx, dy)))
    shellTarget.add(turn.origin).clampLength(0, 0.12)
    const now = performance.now()
    rotation.setFromUnitVectors(turn.point, point)
    rotationAxis.set(rotation.x, rotation.y, rotation.z)
    const angle = 2 * Math.atan2(rotationAxis.length(), rotation.w)
    spin.copy(rotationAxis.normalize()).multiplyScalar(Math.min(6, angle / Math.max(0.012, (now - turn.time) / 1000)))
    turn.point = point
    turn.time = now
  })
  function releaseShell(event) {
    if (turn?.id !== event.pointerId) return
    if (performance.now() - turn.time > 90 || event.type === 'pointercancel') spin.set(0, 0, 0)
    turn = null
    shellTarget.set(0, 0, 0)
    stage.classList.remove('turning')
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(stage, type, releaseShell)

  const backButton = document.getElementById('back')
  let flight = null

  function clearFlight() {
    if (!flight) return
    cancelAnimationFrame(flight.frame)
    for (const animation of flight.animations || []) {
      animation.onfinish = null
      animation.cancel()
    }
    scene.resetCamera(flight.body)
    backButton.classList.remove('in-passage')
    backButton.style.removeProperty('--back-opacity')
    flight.gallery.classList.remove('in-passage')
    for (const name of ['--orb-center', '--orb-opening', '--poster-opacity', '--poster-scale']) {
      flight.gallery.style.removeProperty(name)
    }
    flight = null
    inPassage = false
    lastFrame = 0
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
      flight = { body, gallery, center: body.center.clone().add(shellOffset), progress: returning ? 1 : 0 }
      gallery.classList.add('in-passage')
      backButton.classList.add('in-passage')
      if (scene.software) {
        const start = scene.enter(body, flight.center, 0, 0)
        if (!scene.painted) scene.render()
        flight.animations = compositeTravel(canvas, gallery, backButton, start)
        for (const animation of flight.animations) animation.currentTime = returning ? enterDuration : 0
      }
    }
    if (flight.animations) {
      flight.animations[0].onfinish = finish
      for (const animation of flight.animations) {
        animation.updatePlaybackRate(returning ? -enterDuration / exitDuration : 1)
        animation.play()
      }
      return
    }
    cancelAnimationFrame(flight.frame)
    const from = flight.progress
    const duration = returning ? exitDuration : enterDuration
    const start = performance.now()

    function sample(progress) {
      flight.progress = progress
      const { camera, label, reveal, back, interiorScale } = passageAt(progress)
      const orb = scene.enter(body, flight.center, label, camera)
      const bounds = canvas.getBoundingClientRect()
      const origin = (bounds.left + orb.x) + 'px ' + (bounds.top + orb.y) + 'px'
      backButton.style.setProperty('--back-opacity', back)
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

  let suppressClick = null
  for (const body of bubbles) {
    const button = body.button
    listen(button, 'pointerdown', event => {
      if (turn || drag || event.button !== 0 || !event.isPrimary) return
      suppressClick = null
      drag = { body, id: event.pointerId, startX: event.clientX, startY: event.clientY,
        origin: body.center.clone(), shellOrigin: shellOffset.clone(), active: false }
      button.setPointerCapture(event.pointerId)
    })
    listen(button, 'pointermove', event => {
      if (drag?.id !== event.pointerId || drag.body !== body) return
      const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY
      if (!drag.active && Math.hypot(dx, dy) < 5) return
      drag.active = true
      button.classList.add('dragging')
      const units = viewSize / width
      const origin = drag.origin
      const z = origin.z + dy * units * 0.65
      const depthRatio = (cameraDistance - z) / (cameraDistance - origin.z)
      const lateral = units * (cameraDistance - z) / cameraDistance
      target.set((origin.x + drag.shellOrigin.x) * depthRatio + dx * lateral - shellOffset.x,
        (origin.y + drag.shellOrigin.y) * depthRatio - dy * lateral - shellOffset.y, z)
      target.clampLength(0, innerRadius - body.radius)
      moving = true
      quiet = 0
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
    stage.classList.remove('bubble-rendered', 'bubble-fallback', 'turning')
    scene?.dispose()
  } }
}
