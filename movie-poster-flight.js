// Freeze the visible wall into two textures. During the flight the compositor
// only moves the wall and crossfades the textures, even on a dense gallery.
function wallTexture(gallery, source, width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width)
  canvas.height = Math.ceil(height)
  const ctx = canvas.getContext('2d')
  for (const card of gallery.querySelector('.cover-grid').children) {
    if (card === source) continue
    const box = card.getBoundingClientRect()
    if (box.bottom <= 0 || box.top >= height || box.right <= 0 || box.left >= width) continue
    const image = card.querySelector('img')
    if (image?.naturalWidth) {
      const art = image.getBoundingClientRect()
      ctx.drawImage(image, art.left, art.top, art.width, art.height)
    } else {
      ctx.fillStyle = '#eee'
      ctx.fillRect(box.left, box.top, box.width, box.height)
      ctx.fillStyle = '#505050'
      ctx.font = '12px ' + getComputedStyle(gallery).fontFamily
      ctx.textAlign = 'center'
      ctx.fillText(card.dataset.title, box.left + box.width / 2, box.top + box.height / 2, box.width)
    }
  }
  return canvas
}

function streakTexture(sharp, x, y, settings) {
  const canvas = document.createElement('canvas')
  // Downsampling softens the moving posters without applying a live CSS blur.
  const resolution = 1 / (1 + settings.blurPx * .48)
  canvas.width = Math.max(1, Math.round(sharp.width * resolution))
  canvas.height = Math.max(1, Math.round(sharp.height * resolution))
  const ctx = canvas.getContext('2d')
  ctx.scale(canvas.width / sharp.width, canvas.height / sharp.height)
  ctx.translate(x, y)
  // Successive exposures extend away from the selected poster, keeping its
  // opening clear. All samples are baked before the first animation frame.
  for (let i = 0; i < 6; i++) {
    const scale = 1 + settings.smear * .022 * i
    ctx.globalAlpha = 1 / (i + 1)
    ctx.drawImage(sharp, -x * scale, -y * scale, sharp.width * scale, sharp.height * scale)
  }
  return canvas
}

export function buildMovieFlight(host, gallery, source, origin, settings, timing) {
  const width = host.clientWidth, height = host.clientHeight
  const x = origin.left + origin.width / 2, y = origin.top + origin.height / 2
  const panX = width / 2 - x, panY = height / 2 - y
  const fill = Math.max(width / origin.width, height / origin.height, 1) * settings.zoomIn
  const layer = document.createElement('div')
  layer.className = 'movie-flight-layer'
  layer.inert = true
  layer.setAttribute('aria-hidden', 'true')
  const wall = document.createElement('div')
  wall.className = 'movie-flight-wall'
  wall.style.transformOrigin = x + 'px ' + y + 'px'
  const sharp = wallTexture(gallery, source, width, height)
  const streak = streakTexture(sharp, x, y, settings)
  wall.append(sharp, streak)

  // The shared poster is already docked in the detail header. Use its loaded
  // image for the zoom, leaving the header in place underneath the transition.
  const poster = document.createElement('div')
  poster.className = 'movie-flight-poster'
  Object.assign(poster.style, { left: origin.left + 'px', top: origin.top + 'px',
    width: origin.width + 'px', height: origin.height + 'px' })
  const image = host.querySelector('.detail-art img')
  if (image) {
    const artwork = image.cloneNode()
    artwork.loading = 'eager'
    poster.append(artwork)
  } else {
    poster.textContent = source.dataset.title
  }
  const backdrop = host.querySelector('.movie-backdrop')
  const soft = document.createElement('div')
  soft.className = 'movie-flight-soft'
  soft.style.backgroundImage = backdrop.style.getPropertyValue('--poster-image')
  if (!backdrop.hasAttribute('data-baked')) soft.style.filter = 'blur(8px)'
  poster.append(soft)
  layer.append(wall, poster)
  host.prepend(layer)

  // Let the camera establish the poster before its fine detail starts to soften.
  const blurStart = Math.min(.18, settings.burstMs / timing.duration * .35)
  const wallFrames = [], posterFrames = [], blurFrames = [], focusFrames = []
  for (let i = 0; i <= 40; i++) {
    const t = i / 40
    const eased = t * t * (3 - 2 * t)
    const travel = 1 - (1 - eased) ** (1 + settings.posterEase)
    const scale = fill ** travel
    const progress = Math.max(0, Math.min(1, (travel - blurStart) / (.94 - blurStart)))
    const blur = progress * progress * (3 - 2 * progress)
    blurFrames.push({ opacity: blur })
    focusFrames.push({ filter: `blur(${2 * blur}px)` })
    const bend = settings.bend * .14 * Math.sin(Math.PI * travel)
    const dx = panX * travel - panY * bend, dy = panY * travel + panX * bend
    const pan = `translate3d(${dx}px,${dy}px,0)`
    posterFrames.push({ transform: pan + ` scale(${scale})` })
    const spread = scale * (1 + settings.outwardTravel * .18 * travel)
    wallFrames.push({ transform: pan + ` scale(${spread})` })
  }
  const animations = [
    poster.animate(posterFrames, timing),
    wall.animate(wallFrames, timing),
    streak.animate([{ opacity: 0 }, { opacity: 0, offset: .08 }, { opacity: 1, offset: .6 }, { opacity: 1 }], timing),
    soft.animate(blurFrames, timing),
    layer.animate([{ opacity: 1 }, { opacity: 1, offset: .70 }, { opacity: 0 }], timing),
  ]
  const artwork = poster.querySelector('img')
  if (artwork) animations.push(artwork.animate(focusFrames, timing))
  return { layer, animations }
}
