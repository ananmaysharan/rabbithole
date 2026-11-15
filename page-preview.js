// Keep the live page available for Back. Its thumbnail only needs the portion
// that was on screen, even when the library contains thousands of songs.
const grids = '.media-grid, .song-list, .play-history, .people-grid'
const styles = new CSSStyleSheet()
styles.replaceSync(document.querySelector('style').textContent)

function copyVisible(node, top, bottom) {
  const copy = node.cloneNode(false)
  if (node.nodeType !== Node.ELEMENT_NODE) return copy
  if (node.matches(grids)) {
    const box = node.getBoundingClientRect()
    Object.assign(copy.style, { display: 'block', position: 'relative', height: box.height + 'px', boxSizing: 'border-box' })
    for (const item of node.children) {
      const rect = item.getBoundingClientRect()
      if (!rect.height || rect.bottom <= top || rect.top >= bottom) continue
      const tile = copyVisible(item, top, bottom)
      Object.assign(tile.style, { position: 'absolute', left: rect.left - box.left + 'px',
        top: rect.top - box.top + 'px', width: rect.width + 'px', boxSizing: 'border-box', margin: '0' })
      copy.append(tile)
    }
  } else {
    for (const child of node.childNodes) copy.append(copyVisible(child, top, bottom))
  }
  return copy
}

export function pagePreview(view, label, onReturn) {
  const box = view.getBoundingClientRect()
  const top = Math.max(box.top, document.querySelector('.page-header').getBoundingClientRect().bottom)
  const bottom = Math.min(box.bottom, window.innerHeight)
  const height = Math.max(1, bottom - top)
  const preview = document.createElement('div')
  preview.className = 'page-preview'
  // Fit the captured viewport into a wide, shallow strip on both axes.
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 ' + box.width + ' ' + height)
  svg.setAttribute('preserveAspectRatio', 'none')
  svg.setAttribute('aria-hidden', 'true')
  const content = document.createElementNS(svg.namespaceURI, 'foreignObject')
  content.setAttribute('width', box.width)
  content.setAttribute('height', height)
  const host = document.createElement('div')
  host.inert = true
  host.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;'
  content.append(host)
  svg.append(content)
  const shadow = host.attachShadow({ mode: 'open' })
  shadow.adoptedStyleSheets = [styles]
  const copy = copyVisible(view, top, bottom)
  Object.assign(copy.style, { position: 'absolute', margin: '0', boxSizing: 'border-box',
    width: box.width + 'px', maxWidth: 'none', top: (box.top - top) + 'px',
    left: '0', transform: 'none' })
  shadow.append(copy)
  const button = document.createElement('button')
  button.type = 'button'
  button.title = 'Return to ' + label
  button.setAttribute('aria-label', button.title)
  button.onclick = onReturn
  preview.append(svg, button)
  return { preview, animateIn }

  function animateIn() {
    // The destination keeps moving as older strips flatten, including when
    // another page is opened before the current collapse has finished.
    const stack = preview.parentElement
    let lastScroll = stack.scrollTop
    let follow = true
    const started = performance.now()
    svg.style.position = 'fixed'
    function frame(now) {
      const progress = Math.min(1, Math.max(0, (now - started) / 240))
      if (progress === 1 || !preview.isConnected || !preview.getClientRects().length) {
        svg.removeAttribute('style')
        return
      }
      if (stack.scrollTop < lastScroll - 1) follow = false
      if (follow && stack.lastElementChild === preview) stack.scrollTop = stack.scrollHeight
      lastScroll = stack.scrollTop
      const slot = preview.getBoundingClientRect()
      const remaining = (1 - progress) ** 2 * (1 + 2 * progress)
      const mix = (start, end) => end + remaining * (start - end)
      Object.assign(svg.style, {
        left: mix(box.left, slot.left + preview.clientLeft) + 'px',
        top: mix(top, slot.top + preview.clientTop) + 'px',
        width: mix(box.width, preview.clientWidth) + 'px',
        height: mix(height, preview.clientHeight) + 'px',
      })
      requestAnimationFrame(frame)
    }
    frame(started)
  }
}
