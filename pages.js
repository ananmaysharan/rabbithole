import { pagePreview } from './page-preview.js'

const back = document.querySelector('#back')
const previews = document.querySelector('#page-previews')
const pages = [{ view: document.querySelector('#media'), label: 'Map' }]
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
let motion

function centerOf(element) {
  const box = element.getBoundingClientRect()
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
}

function zoomInto(view, point, scale) {
  if (reducedMotion.matches) return
  const box = view.getBoundingClientRect()
  view.style.transformOrigin = (point.x - box.left) + 'px ' + (point.y - box.top) + 'px'
  motion = view.animate([
    { transform: 'scale(' + scale + ')', opacity: 0.35 },
    { transform: 'scale(1)', opacity: 1 },
  ], { duration: 230, easing: 'cubic-bezier(.2,.75,.25,1)' })
}

function showCurrent() {
  const current = pages.at(-1)
  current.view.hidden = false
  const parent = pages.at(-2)
  back.hidden = !parent
  previews.hidden = !parent
  // Keep existing strips mounted so a second navigation continues their transitions.
  const count = pages.length - 1
  while (previews.childElementCount > count) previews.lastElementChild.remove()
  if (previews.childElementCount < count) previews.append(parent.preview)
  if (parent) {
    back.setAttribute('aria-label', 'Back to ' + parent.label)
    previews.scrollTop = previews.scrollHeight
  }
}

export function openPage(view, label, trigger) {
  const current = pages.at(-1)
  motion?.cancel()
  const point = centerOf(trigger)
  current.trigger = trigger
  current.scroll = window.scrollY
  const index = pages.length - 1
  const { preview, animateIn } = pagePreview(current.view, current.label, () => returnTo(index))
  current.preview = preview
  current.view.hidden = true
  pages.push({ view, label })
  showCurrent()
  window.scrollTo(0, 0)
  const heading = view.querySelector('h2[tabindex]') || view
  heading.focus({ preventScroll: true })
  if (!reducedMotion.matches) animateIn()
  zoomInto(view, point, 0.88)
}

function returnTo(index) {
  if (index < 0 || index >= pages.length - 1) return
  motion?.cancel()
  pages.at(-1).view.hidden = true
  pages.length = index + 1
  pages[index].preview = null
  showCurrent()
  const parent = pages.at(-1)
  window.scrollTo(0, parent.scroll)
  parent.trigger.focus({ preventScroll: true })
  zoomInto(parent.view, centerOf(parent.trigger), 1.12)
}

function goBack() {
  returnTo(pages.length - 2)
}

back.addEventListener('click', goBack)
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !document.querySelector('#map-panel').hidden &&
      !event.target.closest('input, #view-tabs') && pages.length > 1) {
    event.preventDefault()
    goBack()
  }
})

export function showGrid({ id, label, heading, items, renderCard, renderList }, trigger) {
  let view = document.getElementById(id)
  if (!view) {
    view = document.querySelector('#grid-template').content.firstElementChild.cloneNode(true)
    view.id = id
    view.setAttribute('aria-label', label)
    const title = view.querySelector('h2')
    if (heading) title.textContent = heading
    else title.remove()
    const board = view.querySelector('.media-grid')
    if (renderList) board.replaceWith(renderList(items))
    else board.append(...items.map(renderCard))
    document.querySelector('#pages').append(view)
  }
  openPage(view, heading || label, trigger)
  return view
}
