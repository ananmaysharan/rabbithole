const mapPanel = document.querySelector('#map-panel')
const canvas = document.querySelector('#canvas')
const media = document.querySelector('#media')
const back = document.querySelector('#back')
const minScale = 0.7
const maxScale = 2
const levels = [{ view: media, label: 'Media' }]
const cameras = new WeakMap()
const pointers = new Map()
let camera = { x: 0, y: 0, scale: 1 }
let dragged = false

function drawCamera() {
  const { x, y, scale } = camera
  canvas.style.setProperty('--camera', `translate(${x}px, ${y}px) scale(${scale})`)
}

function panBy(dx, dy) {
  camera.x += dx
  camera.y += dy
  drawCamera()
}

// Keep the point under the cursor or fingers anchored as magnification changes.
function zoomBy(factor, anchorX = canvas.clientWidth / 2, anchorY = canvas.clientHeight / 2) {
  const next = Math.max(minScale, Math.min(maxScale, camera.scale * factor))
  const ratio = next / camera.scale
  camera.x = anchorX - (anchorX - camera.x) * ratio
  camera.y = anchorY - (anchorY - camera.y) * ratio
  camera.scale = next
  drawCamera()
}

function showLevel(level) {
  camera = cameras.get(level.view) ?? { x: 0, y: 0, scale: 1 }
  cameras.set(level.view, camera)
  level.view.hidden = false
  drawCamera()
  const parent = levels.at(-2)
  back.hidden = !parent
  if (parent) back.setAttribute('aria-label', 'Back to ' + parent.label)
  canvas.setAttribute('aria-label', level.label + ' canvas')
}

export function enterLevel(view, label, trigger) {
  const current = levels.at(-1)
  current.trigger = trigger
  current.view.hidden = true
  const next = { view, label }
  levels.push(next)
  showLevel(next)
  const target = view.querySelector('h2[tabindex]') || view
  target.focus({ preventScroll: true })
}

function goBack() {
  if (levels.length === 1) return
  levels.pop().view.hidden = true
  const parent = levels.at(-1)
  showLevel(parent)
  parent.trigger.focus({ preventScroll: true })
}

showLevel(levels[0])
back.addEventListener('click', goBack)

canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0 || pointers.size >= 2) return
  if (!pointers.size) dragged = false
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (pointers.size === 2) {
    dragged = true
    for (const id of pointers.keys()) canvas.setPointerCapture(id)
  }
})
window.addEventListener('pointermove', event => {
  const previous = pointers.get(event.pointerId)
  if (!previous) return
  const next = { x: event.clientX, y: event.clientY }
  const dx = next.x - previous.x
  const dy = next.y - previous.y
  if (!dragged && Math.hypot(dx, dy) < 5) return
  if (!dragged) canvas.setPointerCapture(event.pointerId)
  dragged = true
  canvas.classList.add('panning')
  pointers.set(event.pointerId, next)
  if (pointers.size === 2) {
    const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)[1]
    const before = Math.hypot(previous.x - other.x, previous.y - other.y)
    const after = Math.hypot(next.x - other.x, next.y - other.y)
    if (before > 0 && after > 0) zoomBy(after / before, (previous.x + other.x) / 2, (previous.y + other.y) / 2)
    panBy(dx / 2, dy / 2)
  } else {
    panBy(dx, dy)
  }
})
function endPan(event) {
  pointers.delete(event.pointerId)
  if (!pointers.size) canvas.classList.remove('panning')
}
window.addEventListener('pointerup', endPan)
window.addEventListener('pointercancel', endPan)
canvas.addEventListener('click', event => {
  if (dragged && event.detail) event.stopPropagation()
}, true)
canvas.addEventListener('wheel', event => {
  event.preventDefault()
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1
  if (event.ctrlKey || event.metaKey) {
    zoomBy(Math.exp(-event.deltaY * unit * 0.01), event.clientX, event.clientY)
  } else {
    panBy(-event.deltaX * unit, -event.deltaY * unit)
  }
}, { passive: false })
document.addEventListener('keydown', event => {
  if (mapPanel.hidden || event.target.closest('input, #view-tabs') || event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key === '+' || event.key === '=' || event.key === '-') {
    event.preventDefault()
    zoomBy(event.key === '-' ? 1 / 1.25 : 1.25)
    return
  }
  if (event.key === 'Escape' && levels.length > 1) {
    event.preventDefault()
    goBack()
    return
  }
  const step = { ArrowLeft: [64, 0], ArrowRight: [-64, 0], ArrowUp: [0, 64], ArrowDown: [0, -64] }[event.key]
  if (step) {
    event.preventDefault()
    panBy(...step)
  }
})
// Keep keyboard navigation usable after freely panning away from the controls.
canvas.addEventListener('focusin', event => {
  if (!event.target.matches('button:focus-visible')) return
  const rect = event.target.getBoundingClientRect()
  if (rect.right < 0 || rect.left > canvas.clientWidth ||
      rect.bottom < 0 || rect.top > canvas.clientHeight) {
    panBy(canvas.clientWidth / 2 - rect.left - rect.width / 2,
          canvas.clientHeight / 2 - rect.top - rect.height / 2)
  }
})
