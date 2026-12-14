import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { publicationsFor } from './reading-library.js'
import { fetchPublication, PublicationContent } from './wikipedia.jsx'
import { measurePreview } from './feed-preview.js'
import { withoutTitle } from './article-title.js'
import thumbnails from 'virtual:cover-thumbnails'
import { Artwork, useResource } from './ui.jsx'
import { MovieBackdrop } from './movie-backdrop.jsx'
import { CloseGlyph, MiniWindow } from './site-popup.jsx'
import { feedAlbums } from './music.jsx'
import library from './data/letterboxd.json'

const publisherLogos = import.meta.glob('./publisher-logos/*.webp', {
  eager: true, import: 'default', query: '?url&no-inline',
})

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

// Films and albums share the feed. A card's "movie" is either; albums carry square art.
// Worked out on first use, so the album and film pages can import the feed's cards.
const works = () => [...library.watched, ...feedAlbums]

// How much you like a work, from 0 to 1: your star rating for a film (unrated counts as
// three stars), and play count for an album relative to your most played one.
const mostPlays = () => Math.log1p(Math.max(1, ...feedAlbums.map(album => album.plays)))
function fondness(work) {
  if (work.square) return Math.log1p(work.plays) / mostPlays()
  return (work.rating || 3) / 5
}

// Albums you've played lately count for more: up to three times the weight on the day of
// your latest listen, halving in boost every three weeks. "Lately" is measured from your
// newest play in the imported history, so an older import still ranks sensibly.
const latestPlay = () => Math.max(0, ...feedAlbums.map(album => album.recent))
function recency(work) {
  if (!work.square || !work.recent) return 1
  const days = (latestPlay() - work.recent) / 86400
  return 1 + 2 * .5 ** (days / 21)
}

// Each round gives every work with reading one card. Within a round the order is a
// weighted shuffle, so better-loved and recently played work tends to come first.
function rankedCards(list) {
  const pools = list.map(movie => ({
    movie, weight: (.2 + 1.8 * fondness(movie) ** 2) * recency(movie), items: shuffle([...publicationsFor('credits-' + movie.id).values()]),
  })).filter(pool => pool.items.length)
  const cards = []
  for (;;) {
    const round = pools.filter(pool => pool.items.length)
      .map(pool => ({ pool, key: Math.random() ** (1 / pool.weight) }))
      .sort((a, b) => b.key - a.key)
    if (!round.length) break
    for (const { pool } of round) cards.push({ movie: pool.movie, publication: pool.items.pop() })
  }
  return cards
}

// There are far more albums with reviews than films with reading, so rank each on its own
// and deal two films for every album. Whichever runs out first, the other carries on.
export function makeDeck() {
  const films = rankedCards(library.watched), albums = rankedCards(feedAlbums)
  const cards = []
  while (films.length || albums.length) {
    for (let i = 0; i < 2 && films.length; i++) cards.push(films.shift())
    if (albums.length) cards.push(albums.shift())
  }
  return cards
}

// A publisher preview can be just a description. Only open a publication once
// its body is ready. Try the film’s other publications if needed.
async function readableItem(item, signal) {
  const publications = publicationsFor('credits-' + item.movie.id)
  const candidates = item.only ? [item.publication] : [item.publication, ...[...publications.values()].filter(p => p !== item.publication)]
  for (const publication of candidates) {
    signal.throwIfAborted()
    try {
      // In the desktop app, feed cards are read like any link: direct fetch first, then a real
      // window, with the server (and its archives) as the fallback.
      hrefFor.set(publication.endpoint, new URL(publication.article.url).href)
      const page = await readPage(publication.endpoint, false)
      signal.throwIfAborted()
      if (page.nodes?.length || page.pdf) return { movie: item.movie, publication, page }
    } catch (error) { if (signal.aborted) throw error }
  }
  return null
}

// The app's back chevron.
const BackGlyph = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false"><path d="M10.25 3.5 5.75 8l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>

// Evaluate a CSS cubic-bezier() so script can follow a transition's curve.
function cubicBezier(timing) {
  const match = /cubic-bezier\(([^)]+)\)/.exec(timing)
  if (!match) return t => t
  const [x1, y1, x2, y2] = match[1].split(',').map(Number)
  const at = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  return t => {
    let lo = 0, hi = 1, s = t
    for (let i = 0; i < 24; i++) {
      s = (lo + hi) / 2
      if (at(x1, x2, s) < t) lo = s; else hi = s
    }
    return at(y1, y2, s)
  }
}

function FeedReader({ cardRef, surface, preview, animate, expanded, onClosed, onClose }) {
  const dialog = useRef(null)
  // How many lines past the card's preview are showing, so closing can hide them in reverse.
  const shown = useRef(0)
  useLayoutEffect(() => {
    const node = dialog.current
    const card = cardRef.current
    const trigger = card.querySelector('button')
    // Not modal: the reader stays below the page header, so Feed and Home never move or get clipped.
    node.show()
    // Escape steps back one level: the top linked page, or else the article.
    function escape(event) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (history.state?.feedSites?.length) history.back()
      else onClose()
    }
    document.addEventListener('keydown', escape)
    function measureOrigin() {
      const bounds = card.getBoundingClientRect()
      const screen = node.getBoundingClientRect()
      node.style.setProperty('--origin-top', bounds.top - screen.top + card.clientTop + 'px')
      node.style.setProperty('--origin-bottom', screen.bottom - bounds.bottom + card.clientTop + 'px')
      node.style.setProperty('--origin-width', card.clientWidth + 'px')
      // Keep the text where the card was, so it doesn't shift sideways as the card grows.
      node.style.setProperty('--origin-left', bounds.left - screen.left + card.clientLeft + 'px')
      node.style.setProperty('--feed-origin', [
        bounds.top - screen.top, screen.right - bounds.right,
        screen.bottom - bounds.bottom, bounds.left - screen.left,
      ].map(value => value + 'px').join(' '))
    }
    measureOrigin()
    window.addEventListener('resize', measureOrigin)
    // Move the live article and canvas together so text and artwork stay continuous.
    node.prepend(surface)

    return () => {
      window.removeEventListener('resize', measureOrigin)
      document.removeEventListener('keydown', escape)
      // On a film page the card can be gone already, when you leave the page with the article open.
      const scroller = surface.querySelector('.feed-reader-scroll')
      if (scroller) scroller.scrollTop = 0
      if (card.isConnected) card.append(surface)
      node.close()
      node.removeAttribute('data-animate')
      node.removeAttribute('data-full')
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [cardRef, surface, onClose])
  useLayoutEffect(() => {
    const node = dialog.current
    // Commit the measured card bounds before allowing the dialog to transition.
    getComputedStyle(node).clipPath
    node.toggleAttribute('data-animate', animate)
    node.toggleAttribute('data-full', expanded)
    if (expanded) {
      const measured = preview.current
      shown.current = measured?.remaining || 0
      if (!animate || !measured?.remaining || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const body = node.querySelector('.feed-passage')
      const scroller = node.querySelector('.feed-reader-scroll')
      const start = performance.now()
      const duration = Math.min(1350, Math.max(360, measured.remaining * 15))
      let frame
      shown.current = 0
      function finish() {
        cancelAnimationFrame(frame)
        shown.current = measured.remaining
        body.style.removeProperty('clip-path')
      }
      function reveal(now) {
        const progress = Math.max(0, (now - start - 600) / duration)
        if (progress >= 1) { finish(); return }
        shown.current = Math.floor(progress * measured.remaining)
        body.style.clipPath = measured.clipAfter(shown.current)
        frame = requestAnimationFrame(reveal)
      }
      reveal(start)
      scroller.addEventListener('scroll', finish, { once: true })
      // Closing mid-reveal keeps the lines already shown instead of flashing the rest.
      return () => { scroller.removeEventListener('scroll', finish); cancelAnimationFrame(frame) }
    }
    const shrinking = node.getAnimations().find(effect => effect.transitionProperty === 'clip-path')
    if (!shrinking) { onClosed(false); return }
    const scroller = node.querySelector('.feed-reader-scroll')
    const body = node.querySelector('.feed-passage')
    const from = scroller.scrollTop
    // The transition's progress is linear; ease the scroll with the clip's own curve.
    const ease = cubicBezier(getComputedStyle(node).transitionTimingFunction)
    let frame
    // The open's reveal, run backwards with the shrink: the text past the card's preview
    // disappears line by line instead of being cut off at once.
    const measured = preview.current
    const lines = measured?.remaining ? Math.min(shown.current, measured.remaining) : 0
    function returnToStart() {
      const progress = shrinking.effect.getComputedTiming().progress ?? 1
      const eased = ease(progress)
      scroller.scrollTop = from * (1 - eased)
      if (lines) body.style.clipPath = from && progress < .6 ? 'none' : measured.clipAfter(Math.round(lines * (1 - eased)))
      else if (from) body.style.clipPath = 'none'
      if (progress < 1) frame = requestAnimationFrame(returnToStart)
    }
    returnToStart()
    let pending = true
    shrinking.finished.then(() => { if (pending) onClosed(false) }).catch(() => {})
    return () => { pending = false; cancelAnimationFrame(frame); body.style.removeProperty('clip-path') }
  }, [expanded, onClosed, animate, preview])
  return <dialog className="feed-reader" ref={dialog} aria-labelledby="feed-reader-title"
>
    {desktop && <button className="glass-button feed-back" aria-label="Back to feed" autoFocus onClick={onClose}><BackGlyph /></button>}
    <button className="glass-button feed-close" aria-label="Close article" onClick={onClose}><CloseGlyph /></button>
  </dialog>
}

function FeedLink({ href, onEnter, children }) {
  function enter(event) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onEnter(href, event.currentTarget, event.currentTarget.textContent)
  }
  return <a href={href} onClick={enter} target="_blank" rel="noopener noreferrer">{children}</a>
}

// The author and, when the page gives one, the year it was published: "Michael Roffman · 2016".
function publishedYear(published) {
  const year = Number(String(published || '').match(/\b(1[89]\d\d|20\d\d)\b/)?.[1])
  return year && year <= new Date().getFullYear() + 1 ? year : null
}
function Byline({ page, className }) {
  const parts = [page?.byline?.trim(), publishedYear(page?.published)].filter(Boolean)
  return parts.length ? <p className={className}>{parts.join(' · ')}</p> : null
}

// Any other link is read on the server, since most publishers refuse to be framed.
const linkEndpoint = href => '/api/reading-link/' + btoa(new URL(href).href).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
// A known publication has its own indexed endpoint; anything else goes through the link reader.
// Video links play in the site's own embedded player instead of going through the reader.
function videoEmbed(href) {
  const url = URL.parse(href)
  if (!url) return null
  const host = url.hostname.replace(/^(www|m|music)\./, '')
  const youtube = host === 'youtu.be' ? url.pathname.slice(1)
    : ['youtube.com', 'youtube-nocookie.com'].includes(host) && (url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1])
  if (youtube) return 'https://www.youtube-nocookie.com/embed/' + youtube.split(/[?&/]/)[0]
  const vimeo = host === 'vimeo.com' && url.pathname.match(/^\/(\d+)/)?.[1]
  return vimeo ? 'https://player.vimeo.com/video/' + vimeo : null
}

// Each endpoint remembers the page it stands for, so the desktop app can read it directly.
const hrefFor = new Map()
function endpointFor(href, movie) {
  const url = new URL(href)
  url.hash = ''
  const endpoint = publicationsFor('credits-' + movie.id).get(url.href)?.endpoint || linkEndpoint(href)
  hrefFor.set(endpoint, url.href)
  return endpoint
}

// In the desktop app, read the page in a real browser window first; the server reader
// (with its archive fallback) is the backup, and the only path in a normal browser.
const desktop = globalThis.rabbithole
function withNodes(page) {
  const template = document.createElement('template')
  template.innerHTML = page.html
  return { ...page, nodes: [...template.content.childNodes] }
}
// Every source tried, desktop and server, travels with the page for the debug button.
function fromServer(endpoint, before = []) {
  return fetchPublication(endpoint).then(page => ({ ...page, attempts: [...before, ...page.attempts || []] }),
    error => ({ attempts: [...before, { source: 'server', url: endpoint, result: 'request failed: ' + error.message }] }))
}
function readPage(endpoint, interactive) {
  const href = hrefFor.get(endpoint)
  if (!desktop || !href) return fromServer(endpoint)
  return desktop.readPage(href, { interactive }).catch(error => ({ attempts: [{ source: 'desktop window', url: href, result: String(error) }] }))
    .then(page => page?.kind === 'site' ? page : page?.html ? withNodes(page) : fromServer(endpoint, page?.attempts))
}

// When a page can't be read, copy everything needed to debug it: the page, the trail of
// links that led there, and what each source answered.
function DebugButton({ href, endpoint, page, trail }) {
  const [copied, setCopied] = useState(false)
  function copy() {
    const report = {
      page: href, endpoint, app: desktop ? 'desktop' : 'browser', at: new Date().toISOString(),
      trail, attempts: page?.attempts || [], summary: page?.preview || null,
    }
    navigator.clipboard.writeText(JSON.stringify(report, null, 2)).then(() => setCopied(true), () => {})
  }
  return <button type="button" className="debug-copy" onClick={copy}>{copied ? 'Copied' : 'Copy debug info'}</button>
}

// One shared cache, so a page prefetched while reading opens with its text ready.
// A preload never asks you to pass a bot check, so opening such a page tries again.
const pageCache = new Map()
function loadPage(endpoint, interactive = true) {
  const cached = pageCache.get(endpoint)
  if (cached && !(interactive && cached.unread)) return cached.page
  const entry = { unread: false }
  entry.page = readPage(endpoint, interactive).then(page => {
    entry.result = page
    entry.unread = !interactive && !page.nodes && !page.pdf && page.kind !== 'site'
    return page
  }, error => {
    pageCache.delete(endpoint)
    throw error
  })
  pageCache.set(endpoint, entry)
  return entry.page
}

const openPage = endpoint => loadPage(endpoint, true)
// A preloaded page already known not to be an article: open it as an in-context pop-up.
function knownSite(endpoint) {
  const page = pageCache.get(endpoint)?.result
  return desktop && ['site', 'listing'].includes(page?.kind) ? page.url || hrefFor.get(endpoint) : null
}
// Prefetch a few at a time, in the order the reader reaches the links.
const prefetchQueue = []
let prefetching = 0
function prefetchPage(endpoint) {
  if (pageCache.has(endpoint) || prefetchQueue.includes(endpoint) || videoEmbed(hrefFor.get(endpoint) || '')) return
  prefetchQueue.push(endpoint)
  pumpPrefetch()
}
function pumpPrefetch() {
  while (prefetching < 3 && prefetchQueue.length) {
    prefetching++
    loadPage(prefetchQueue.shift(), false).catch(() => {}).finally(() => { prefetching--; pumpPrefetch() })
  }
}

function LinkedPage({ href, endpoint, label, source, domain, grown, renderLink, trail }) {
  const resource = useResource(openPage, endpoint)
  const page = resource.data
  const article = { url: href, title: label || page?.title || domain }
  // Anything that isn't clearly an article is shown as the real page, in a small floating window.
  if (desktop && grown && ['site', 'listing'].includes(page?.kind)) return <MiniWindow href={page.url || href} />
  return <>
    <h2>{article.title}</h2>
    <p className="linked-source">{source || page?.site || domain}</p>
    <Byline page={page} />
    {!grown ? null : page?.nodes || page?.pdf ? <div className="linked-passage"><PublicationContent article={article} page={withoutTitle(page, article.title)} renderLink={renderLink} /></div>
      : !page && !resource.error ? <p role="status">Loading…</p>
      : <>{page?.preview && <p>{page.preview}</p>}<p>This page couldn’t be read, and no archived copy was found.</p>
        <DebugButton href={href} endpoint={endpoint} page={page} trail={trail} /></>}
  </>
}

function LinkedSite({ site, depth, count, movie, publication, currentPage, renderLink, trail, leaving, onGone, close, closeAll }) {
  const ref = useRef(null)
  const motion = useRef(null)
  // Lay out the article body only after the grow, so it can't stall the animation.
  const [grown, setGrown] = useState(false)
  // In-context pop-up, like Little Arc: the real page in a floating window that grows out of the
  // pill, over the article (which stays visible behind a light dim), with its own X.
  function popUp(dialog) {
    const below = depth ? document.querySelector(`.feed-linked-site[data-depth="${depth - 1}"]`) : document.querySelector('dialog.feed-reader[open]')
    below?.toggleAttribute('data-covered', true)
    const window = dialog.querySelector('.mini-window')
    const box = window.getBoundingClientRect()
    const [left, top, right, bottom] = site.rect || [.5, .5, .5, .5]
    const shrunk = {
      transform: `translate(${(left + right) / 2 * innerWidth - (box.left + box.width / 2)}px, ${(top + bottom) / 2 * innerHeight - (box.top + box.height / 2)}px) scale(${Math.max(.04, (right - left) * innerWidth / box.width)})`,
      opacity: 0,
    }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    setGrown(false)
    if (still) setGrown(true)
    else {
      // Only the empty window frame moves, which the compositor handles smoothly; the page
      // loads once it has landed.
      window.animate([shrunk, { transform: 'none', opacity: 1 }], { duration: 340, easing: 'cubic-bezier(.2,.9,.25,1)' })
        .finished.then(() => setGrown(true), () => {})
      dialog.animate([{ backgroundColor: 'rgb(0 0 0 / 0%)' }, { backgroundColor: 'rgb(0 0 0 / 28%)' }], { duration: 340, easing: 'ease-out' })
    }
    motion.current = { shrink: done => {
      below?.removeAttribute('data-covered')
      if (still) { done(); return }
      dialog.animate([{ backgroundColor: 'rgb(0 0 0 / 28%)' }, { backgroundColor: 'rgb(0 0 0 / 0%)' }], { duration: 260, fill: 'forwards' })
      window.animate([{ transform: 'none', opacity: 1 }, shrunk], { duration: 260, easing: 'cubic-bezier(.4,0,.8,.6)', fill: 'forwards' }).finished.then(done, done)
    } }
    return () => { motion.current = null; below?.removeAttribute('data-covered'); dialog.close() }
  }
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.show()
    if (desktop && site.popup) return popUp(dialog)
    setGrown(false)
    // The pill grows into the dialog's actual bounds, including any stacked rims.
    const [left, top, right, bottom] = site.rect || [site.x, site.y, site.x, site.y]
    const radius = site.radius ?? 8
    const pill = { x: left * innerWidth, y: top * innerHeight, w: (right - left) * innerWidth, h: (bottom - top) * innerHeight }
    // The page below (the feed article, or the previous linked page) is wiped only where the pill covers it.
    const below = depth ? document.querySelector(`.feed-linked-site[data-depth="${depth - 1}"]`) : document.querySelector('dialog.feed-reader[open]')
    const article = below?.querySelector(depth ? '.linked-copy' : '.feed-reader-scroll')
    if (!desktop && below) below.inert = true
    let box, target, corner
    const hole = ({ x, y, w, h }, rounding) => {
      x -= box.left; y -= box.top
      const r = Math.min(rounding, w / 2, h / 2)
      return `path(evenodd, "M0 0 H${box.width} V${box.height} H0 Z M${x + r} ${y} H${x + w - r} A${r} ${r} 0 0 1 ${x + w} ${y + r}` +
        ` V${y + h - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} H${x + r} A${r} ${r} 0 0 1 ${x} ${y + h - r}` +
        ` V${y + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z")`
    }
    const ghost = dialog.querySelector('.linked-ghost')
    const content = dialog.querySelectorAll(':scope > :not(.linked-ghost)')
    // Work in viewport coordinates for both clips, then offset each into its own layer.
    function frameAt(k) {
      const x = pill.x + (target.left - pill.x) * k
      const y = pill.y + (target.top - pill.y) * k
      const w = pill.w + (target.width - pill.w) * k
      const h = pill.h + (target.height - pill.h) * k
      const rounding = radius + (corner - radius) * k
      dialog.style.clipPath = `inset(${y - target.top}px ${target.right - x - w}px ${target.bottom - y - h}px ${x - target.left}px round ${rounding}px)`
      if (article) {
        article.style.clipPath = hole({ x, y, w, h }, rounding)
        // Fade any text left in the narrow rim as the frame settles.
        if (!desktop) article.style.opacity = Math.min(1, (1 - k) / .15)
      }
      // The pill's own words stay put, then fade as the page fills; the new page fades in behind them.
      if (ghost) ghost.style.opacity = Math.max(0, 1 - k / .35)
      for (const node of content) node.style.opacity = Math.min(1, Math.max(0, (k - .3) / .7))
      dialog.style.setProperty('--level-shade', `rgb(0 0 0 / ${10 * k}%)`)
    }
    function covered() {
      dialog.style.removeProperty('clip-path')
      for (const node of content) node.style.removeProperty('opacity')
      dialog.style.removeProperty('--level-shade')
      if (ghost) ghost.style.opacity = 0
      if (article) article.style.clipPath = 'inset(50%)' // fully covered, corners included
      dialog.toggleAttribute('data-covering', true)
      below?.toggleAttribute('data-covered', true)
      setGrown(true)
    }
    const ease = cubicBezier('cubic-bezier(.82,0,.55,1)')
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let frame, progress = 0
    // Play the grow forwards, or the same curve backwards to shrink into the pill.
    function play(forwards, done) {
      cancelAnimationFrame(frame)
      if (still) { done(); return }
      target = dialog.getBoundingClientRect()
      box = article?.getBoundingClientRect()
      corner = desktop ? radius : parseFloat(getComputedStyle(dialog).borderTopLeftRadius)
      if (ghost && !desktop) {
        ghost.style.left = pill.x - target.left - dialog.clientLeft + 'px'
        ghost.style.top = pill.y - target.top - dialog.clientTop + 'px'
        ghost.style.width = pill.w + 'px'
        ghost.style.height = pill.h + 'px'
      }
      const start = performance.now()
      const from = progress
      const step = now => {
        const elapsed = (now - start) / 850
        progress = forwards ? Math.min(1, from + elapsed) : Math.max(0, from - elapsed)
        frameAt(ease(progress))
        if (progress !== (forwards ? 1 : 0)) frame = requestAnimationFrame(step)
        else done()
      }
      step(start)
    }
    play(true, covered)
    motion.current = { shrink: done => {
      dialog.removeAttribute('data-covering')
      below?.removeAttribute('data-covered')
      play(false, done)
      return () => { if (motion.current) play(true, covered) }
    } }
    return () => {
      cancelAnimationFrame(frame)
      motion.current = null
      article?.style.removeProperty('clip-path')
      if (!desktop && below) {
        below.inert = false
        article?.style.removeProperty('opacity')
      }
      dialog.removeAttribute('data-covering')
      below?.removeAttribute('data-covered')
      dialog.close()
    }
  }, [site, depth])
  useLayoutEffect(() => {
    if (leaving) {
      const cancel = motion.current?.shrink(() => onGone(depth))
      if (!desktop) return cancel
    }
  }, [leaving, onGone, depth])
  // Stay a screen ahead here too, so the next level opens with its text ready.
  useEffect(() => {
    if (!grown || leaving) return
    // A pop-up window shows the real site, with no article text to watch.
    const copy = ref.current?.querySelector('.linked-copy')
    if (!copy) return
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        observer.unobserve(entry.target)
        const url = URL.parse(entry.target.href)
        if (url && ['https:', 'http:'].includes(url.protocol)) prefetchPage(endpointFor(url.href, movie))
      }
    }, { root: copy, rootMargin: '0px 0px 100% 0px' })
    const watch = () => copy.querySelectorAll('.linked-passage a[href]').forEach(link => observer.observe(link))
    watch()
    // The body can arrive after the grow; watch its links once it renders.
    const mutations = new MutationObserver(watch)
    mutations.observe(copy, { childList: true, subtree: true })
    return () => { observer.disconnect(); mutations.disconnect() }
  }, [grown, leaving, movie])
  const domain = new URL(site.href).hostname
  if (desktop && site.popup) return <dialog ref={ref} className="feed-linked-site popup" data-depth={depth} aria-label={site.label || domain}
    onClick={event => { if (event.target === event.currentTarget) close() }}>
    <button className="glass-button linked-close" onClick={close} aria-label="Close"><CloseGlyph /></button>
    <MiniWindow href={site.popup} load={grown} />
  </dialog>
  return <dialog ref={ref} className="feed-linked-site" data-depth={depth}
    style={desktop ? undefined : { '--level': depth + 1, '--levels': count }}
    data-stack={desktop ? undefined : ''} aria-label={publication?.article.title || site.label || domain}>
    {site.rect && <span className="linked-ghost" aria-hidden="true" style={{
      left: site.rect[0] * 100 + '%', top: site.rect[1] * 100 + '%',
      width: (site.rect[2] - site.rect[0]) * 100 + '%', height: (site.rect[3] - site.rect[1]) * 100 + '%',
      font: site.font, paddingInline: site.paddingInline,
    }}>{site.label}</span>}
    {desktop && <button className="glass-button linked-back" onClick={close} autoFocus aria-label="Back to article"><BackGlyph /></button>}
    <button className="glass-button linked-close" onClick={closeAll} aria-label="Close article"><CloseGlyph /></button>
    <article className="linked-copy" data-video={videoEmbed(site.href) ? '' : undefined}>
      {/* A video is just the player, centred, with no heading or source line. */}
      {videoEmbed(site.href) ? grown && <div className="linked-video"><iframe src={videoEmbed(site.href)} title={site.label || 'Video'}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen /></div>
      : publication && currentPage ? <>
        <h2>{publication.article.title}</h2>
        <p className="linked-source">{publication.article.publisher}</p>
        <Byline page={currentPage} />
        {grown && <div className="linked-passage"><PublicationContent article={publication.article} page={withoutTitle(currentPage, publication.article.title)} renderLink={renderLink} /></div>}
      </> : <LinkedPage href={site.href} endpoint={endpointFor(site.href, movie)} domain={domain} grown={grown}
        label={publication?.article.title} source={publication?.article.publisher} renderLink={renderLink} trail={trail} />}
    </article>
  </dialog>
}

const Slide = memo(function Slide({ item, active, index, onOpen, expanded, onClose, layer }) {
  const host = useRef(null)
  const card = useRef(null)
  const openedFromCard = useRef(false)
  const [retainReader, setRetainReader] = useState(false)
  useLayoutEffect(() => {
    if (!active) setRetainReader(false)
    else if (expanded) setRetainReader(true)
  }, [active, expanded])
  const [surface] = useState(() => {
    const element = document.createElement('div')
    element.className = 'feed-surface'
    return element
  })
  // How light the cover behind this card is, from 0 to 1. Light covers get a darker backdrop
  // so white text stays readable.
  useEffect(() => {
    const image = new Image()
    image.onload = () => {
      try {
        const canvas = Object.assign(document.createElement('canvas'), { width: 12, height: 12 })
        const pen = canvas.getContext('2d', { willReadFrequently: true })
        pen.drawImage(image, 0, 0, 12, 12)
        const pixels = pen.getImageData(0, 0, 12, 12).data
        let light = 0
        for (let i = 0; i < pixels.length; i += 4) light += .2126 * pixels[i] + .7152 * pixels[i + 1] + .0722 * pixels[i + 2]
        surface.style.setProperty('--backdrop-light', (light / (pixels.length / 4) / 255).toFixed(2))
      } catch { /* A cover from another site can't be measured; keep the usual shade. */ }
    }
    image.src = thumbnails[item.movie.poster] || item.movie.poster
  }, [item.movie.poster, surface])
  const [visible, setVisible] = useState(false)
  useLayoutEffect(() => {
    if (!surface.parentElement) card.current.append(surface)
    return () => surface.remove()
  }, [surface])
  useEffect(() => {
    if (!active) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting),
      { root: host.current.parentElement, threshold: 0.01 })
    observer.observe(host.current)
    return () => observer.disconnect()
  }, [active])
  const [near, setNear] = useState(false)
  const [resolved, setResolved] = useState(null)
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    if (!active || !item.publication || near) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setNear(true)
    // Start reading four screens ahead, so the full article is ready before you reach it.
    }, { root: host.current.parentElement, rootMargin: '400% 0px' })
    observer.observe(host.current)
    return () => observer.disconnect()
  }, [item, near, active])
  useEffect(() => {
    if (!active || !item.publication || (!near && !expanded) || resolved || unavailable) return
    const controller = new AbortController()
    readableItem(item, controller.signal).then(result => {
      if (!controller.signal.aborted) result ? setResolved(result) : setUnavailable(true)
    }).catch(() => {})
    return () => controller.abort()
  }, [item, near, active, expanded, resolved, unavailable])
  const ready = resolved
  const { movie, publication, page } = ready || item
  const { title, publisher, description, url } = publication.article
  const publisherSlug = publisher.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
  const logo = publisherLogos[`./publisher-logos/${publisherSlug}.webp`]
  const inReader = active && (expanded || retainReader) && !!ready
  // Linked pages stack: each link opened from a linked page adds another level.
  const [sites, setSites] = useState([])
  useEffect(() => {
    if (!expanded) { setSites([]); return }
    function restore() {
      const saved = history.state?.feedSites
      const valid = Array.isArray(saved) ? saved.filter(site => ['https:', 'http:'].includes(URL.parse(site?.href)?.protocol)) : []
      // History hands back copies. Reuse the levels already open, so they don't replay their grow.
      setSites(current => valid.map((site, depth) => current[depth]?.href === site.href ? current[depth] : site))
    }
    restore()
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [expanded])
  // Keep pages mounted after Back, so the top one can shrink into its pill.
  const [shownSites, setShownSites] = useState([])
  useLayoutEffect(() => {
    if (!expanded) setShownSites([])
    else setShownSites(shown => sites.length >= shown.length ? sites : shown)
  }, [sites, expanded])
  const dropSite = useCallback(depth => setShownSites(shown => shown.slice(0, depth)), [])
  function enterLink(href, link, label) {
    // A pill that wraps onto two lines grows from its first line alone, not the box around both.
    const rect = link.getClientRects()[0] || link.getBoundingClientRect()
    const next = { href, label, x: (rect.left + rect.width / 2) / innerWidth, y: (rect.top + rect.height / 2) / innerHeight,
      rect: [rect.left / innerWidth, rect.top / innerHeight, rect.right / innerWidth, rect.bottom / innerHeight],
      radius: parseFloat(getComputedStyle(link).borderTopLeftRadius) || 0,
      font: getComputedStyle(link).font, paddingInline: getComputedStyle(link).paddingInline,
      popup: knownSite(endpointFor(href, movie)) }
    // Build on the open levels themselves, not history's copies of them.
    const stack = [...sites, next]
    history.pushState({ ...history.state, feedSites: stack }, '')
    setSites(stack)
  }
  function readerLink(href, children, key) {
    return <FeedLink key={key} href={href} onEnter={enterLink}>{children}</FeedLink>
  }
  function publicationAt(href) {
    const url = new URL(href)
    url.hash = ''
    return publicationsFor('credits-' + movie.id).get(url.href)
  }
  const passage = useRef(null)
  const preview = useRef(null)
  // Stay a screen ahead of the reader: load each link's page as it nears the viewport.
  useEffect(() => {
    if (!inReader || !expanded || !page?.nodes) return
    const scroller = surface.querySelector('.feed-reader-scroll')
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        observer.unobserve(entry.target)
        const url = URL.parse(entry.target.href)
        if (url && ['https:', 'http:'].includes(url.protocol)) prefetchPage(endpointFor(url.href, movie))
      }
    }, { root: scroller, rootMargin: '0px 0px 100% 0px' })
    passage.current.querySelectorAll('a[href]').forEach(link => observer.observe(link))
    return () => observer.disconnect()
  }, [inReader, expanded, page, movie, surface])
  useLayoutEffect(() => {
    if (inReader || !active) return
    const body = passage.current
    const element = card.current
    function fitPreview() {
      const bounds = element.getBoundingClientRect()
      const inset = body.getBoundingClientRect().left - bounds.left
      const available = bounds.bottom - body.getBoundingClientRect().top - inset
      preview.current = measurePreview(body, available, bounds.height)
      surface.style.setProperty('--preview-clip', preview.current?.clip || 'none')
    }
    fitPreview()
    const observer = new ResizeObserver(fitPreview)
    observer.observe(element)
    observer.observe(body)
    observer.observe(body.parentElement)
    return () => observer.disconnect()
  }, [inReader, surface, ready, active])
  return <div className="feed-slide" ref={host} data-feed-index={index}>
    <article className="feed-card" ref={card}>
      {unavailable ? <a className="feed-reading-link" href={url} target="_blank" rel="noreferrer"
        aria-label={'Read ' + title + ' on ' + publisher} aria-description={description} /> :
        <button className="feed-reading-link" disabled={!ready} aria-description={page?.excerpt || description} aria-label={'Read ' + title + ' in ' + publisher}
          onClick={() => { openedFromCard.current = true; onOpen(index, ready) }} />}
    </article>
    {createPortal(<>
      <MovieBackdrop poster={movie.poster} active={active && (visible || expanded || retainReader)} speed={0.2} />
      <div className="feed-reader-scroll" inert={!inReader}>
        <article className="feed-prose">
          <div className="feed-masthead" style={movie.square ? { '--poster-aspect': 1 } : undefined}>
            {movie.poster && <Artwork className="feed-poster" src={thumbnails[movie.poster] || movie.poster} fallback={movie.poster} alt={movie.title + (movie.square ? ' cover' : ' poster')} />}
            <strong className="feed-source">
              {logo ? <img src={logo} alt={publisher} /> : publisher}
            </strong>
          </div>
          <h1 className="feed-headline" id={inReader ? 'feed-reader-title' : undefined}>
             {title}
          </h1>
          <Byline page={page} className="feed-byline" />
          <div className="feed-passage" ref={passage}>
            {page?.nodes || (inReader && page?.pdf) ? <PublicationContent article={publication.article} page={withoutTitle(page, publication.article.title)} renderLink={readerLink} /> :
              // Never a summary while the full article is on its way; only if none can be read.
              unavailable && <p>{description}</p>}
          </div>
        </article>
      </div>
    </>, surface)}
    {inReader && layered(layer, <>
    <FeedReader expanded={expanded} onClosed={setRetainReader} cardRef={card} surface={surface} preview={preview} animate={openedFromCard.current} onClose={onClose} />
    {/* Float above the animated dialogs. Film and album pages already provide Back. */}
    {!desktop && !layer && expanded && <button className="glass-button reader-back" autoFocus
      aria-label={sites.length ? 'Back to article' : 'Back to feed'} onClick={onClose}><BackGlyph /></button>}
    {shownSites.map((site, depth) => {
      const linked = publicationAt(site.href)
      // How you got here: the feed card, then each link opened on the way.
      const trail = [{ feed: movie.title, article: publication.article.title, url: publication.article.url },
        ...shownSites.slice(0, depth + 1).map(step => ({ link: step.label, url: step.href }))]
      return <LinkedSite key={depth + site.href} depth={depth} count={shownSites.length} site={site} trail={trail} leaving={depth >= sites.length} onGone={dropSite}
        movie={movie} publication={linked} currentPage={linked === publication ? page : undefined} renderLink={readerLink}
        close={() => history.back()} closeAll={() => history.go(-(sites.length + (history.state?.feedReader ? 1 : 0)))} />
    })}</>)}
  </div>
})

// On a film or album page the open reader lives in its own layer over the whole page.
const layered = (layer, tree) => layer ? createPortal(tree, layer) : tree

function savedOrigin() {
  const saved = history.state?.feedOrigin
  if (!saved || !Number.isSafeInteger(saved.index) || saved.index < 0) return null
  const movie = works().find(m => String(m.id) === String(saved.movieId))
  if (!movie) return null
  const publication = publicationsFor('credits-' + movie.id).get(saved.url)
  return publication ? { index: saved.index, item: { movie, publication } } : null
}

const batch = 8
// The feed's own article is open, not one opened from a film or album page.
const feedReaderOpen = () => history.state?.feedReader && !history.state.readingDeck
export function Feed({ panel, active }) {
  const [deck] = useState(makeDeck)
  const [origin] = useState(savedOrigin)
  const [range, setRange] = useState(() => {
    const start = Math.max(0, (origin?.index || 0) - 1)
    return { start, end: start + batch }
  })
  const [opened, setOpened] = useState(() => feedReaderOpen() ? origin?.index : null)
  useLayoutEffect(() => {
    if (origin && panel.current) panel.current.scrollTop = (origin.index - Math.max(0, origin.index - 1)) * panel.current.clientHeight
  }, [origin, panel])
  useEffect(() => {
    function restore() { setOpened(feedReaderOpen() ? history.state.feedOrigin?.index : null) }
    restore()
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [active])
  const open = useCallback((index, item) => {
    const feedOrigin = { index, movieId: item.movie.id, url: item.publication.article.url }
    history.replaceState({ ...history.state, feedOrigin }, '')
    history.pushState({ ...history.state, feedReader: true }, '')
    setOpened(index)
  }, [])
  const close = useCallback(() => { if (history.state?.feedReader) history.back() }, [])
  useEffect(() => {
    const element = panel.current
    function onScroll() {
      const height = element.clientHeight
      if (!height || !deck.length || history.state?.feedReader) return
      const { start, end } = range
      let next, anchor
      if (element.scrollHeight - element.scrollTop - height < 2 * height) {
        const trim = end - start >= 3 * batch
        next = { start: trim ? start + batch : start, end: end + batch }
        if (trim) anchor = element.children[batch]
      } else if (start > 0 && element.scrollTop < 2 * height) {
        anchor = element.firstElementChild
        // Never step back past the first card.
        const shift = Math.min(batch, start)
        next = { start: start - shift, end: end - shift }
      } else return
      const before = anchor?.getBoundingClientRect().top
      flushSync(() => setRange(next))
      if (anchor) element.scrollTop += anchor.getBoundingClientRect().top - before
    }
    function onKey(event) {
      const direction = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[event.key]
      if (!direction || event.target.closest('dialog') || event.altKey || event.ctrlKey || event.metaKey) return
      event.preventDefault()
      element.scrollBy(0, direction * element.clientHeight)
    }
    element.addEventListener('scroll', onScroll, { passive: true })
    element.addEventListener('keydown', onKey)
    return () => {
      element.removeEventListener('scroll', onScroll)
      element.removeEventListener('keydown', onKey)
    }
  }, [deck, panel, range])
  if (!deck.length) return 'No feed items available yet.'
  return Array.from({ length: range.end - range.start }, (_, i) => {
    const index = range.start + i
    return <Slide key={index} index={index} active={active}
      item={origin?.index === index ? origin.item : deck[(index % deck.length + deck.length) % deck.length]}
      expanded={active && opened === index} onOpen={open} onClose={close} />
  })
}

// A film or album's reading, as feed cards stacked in a column you scroll down through. Each
// opens exactly as in the feed: the card grows to fill the window, with link pills that open
// linked pages inside it.
export function ReadingDeck({ movie, owner }) {
  const column = useRef(null)
  const items = useMemo(() => [...publicationsFor(owner).values()].map(publication => ({ movie, publication, only: true })), [movie, owner])
  const [opened, setOpened] = useState(null)
  // The reader and its linked pages open in a layer of their own, above the page and below the tabs.
  const [layer] = useState(() => Object.assign(document.createElement('div'), { className: 'reading-deck-layer' }))
  useLayoutEffect(() => {
    document.body.append(layer)
    return () => layer.remove()
  }, [layer])
  useEffect(() => {
    function restore() {
      const saved = history.state?.readingDeck
      setOpened(history.state?.feedReader && saved?.owner === owner ? saved.index : null)
    }
    restore()
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [owner])
  const open = useCallback(index => {
    history.pushState({ ...history.state, feedReader: true, readingDeck: { owner, index } }, '')
    setOpened(index)
  }, [owner])
  const close = useCallback(() => { if (history.state?.feedReader) history.back() }, [])
  // Reach down to the bottom of the window, whatever sits above the column.
  useLayoutEffect(() => {
    const element = column.current
    if (!element) return
    const fit = () => {
      if (!element.isConnected) return
      let top = element.getBoundingClientRect().top
      for (let node = element.parentElement; node; node = node.parentElement) top += node.scrollTop
      element.style.setProperty('--cards-height', Math.max(320, innerHeight - top) + 'px')
    }
    fit()
    const timers = [250, 700, 1400].map(delay => setTimeout(fit, delay))
    // Measured on the next frame: resizing the column itself would otherwise re-trigger the observer.
    const observer = new ResizeObserver(() => requestAnimationFrame(fit))
    observer.observe(element.parentElement)
    addEventListener('resize', fit)
    return () => { timers.forEach(clearTimeout); observer.disconnect(); removeEventListener('resize', fit) }
  }, [items.length])
  if (!items.length) return null
  // The top edge only fades once the cards have scrolled.
  return <section className="reading-deck" ref={column} aria-label="Further reading"
    onScroll={event => event.currentTarget.toggleAttribute('data-scrolled', event.currentTarget.scrollTop > 0)}>
    {items.map((item, index) => <Slide key={item.publication.article.url} index={index} item={item} active
      expanded={opened === index} onOpen={open} onClose={close} layer={layer} />)}
  </section>
}
