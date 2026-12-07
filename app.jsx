import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { GearIcon } from '@phosphor-icons/react/Gear'
import { createRoot } from 'react-dom/client'
import { DetailNavigation, Navigation } from './ui.jsx'
import { measureArtwork } from './detail-room.js'
import { BubblePage } from './bubble-page.jsx'
import { Home, categories } from './home.jsx'
import { restoreMoviePage } from './movies.jsx'
import { restoreMusicPage } from './music.jsx'
import { restoreBookPage } from './books.jsx'
import { restoreDetailPanel } from './detail.jsx'
import { Settings } from './settings.jsx'
import { AlbumWallControls } from './album-wall-controls.jsx'
import { SearchBar } from './search-bar.jsx'
import './app.css'

const home = { id: 'media', label: 'Home', ariaLabel: 'Media categories' }
// Older bookmarks used panel IDs. Normalize them before restoring the view.
if (location.hash === '#feed-panel' || location.hash === '#map-panel') {
  const path = location.hash === '#feed-panel' ? '/feed' : '/home'
  history.replaceState(history.state, '', path + location.search)
}
const currentView = () => location.pathname

const navigationKey = 'rabbithole:navigation:v1'

function restoreNavigation(savedTrail) {
  const pages = new Map([home, ...categories].map(page => [page.id, page]))
  const stack = [{ page: home }]
  try {
    let trail = savedTrail ?? history.state?.trail
    if (!savedTrail && trail) {
      const saved = JSON.parse(sessionStorage.getItem(navigationKey))
      if (Array.isArray(saved) && samePath(saved, trail)) trail = saved
    }
    if (Array.isArray(trail)) for (const saved of trail) {
      if (typeof saved?.id !== 'string' || typeof saved.label !== 'string') break
      const category = categories.find(item => item.id === saved.id)
      let page = category || restoreMoviePage(saved) || restoreMusicPage(saved)
        || restoreBookPage(saved) || restoreDetailPanel(stack.at(-1).page, saved)
      if (!page) break
      if (saved.bubbleOrigin && page.artDetail) page = { ...page, bubbleDive: true, zoomId: page.id }
      pages.set(page.id, page)
      stack.push({ page, scroll: saved.scroll })
    }
  } catch { /* A missing or outdated entry leaves its closest available parent open. */ }
  return { pages, stack }
}

function serializeTrail(stack) {
  return stack.slice(1).map(({ page, scroll }) => {
    const { id, label, heading, photo } = page
    return { id, label, heading, photo, scroll, bubbleOrigin: page.artDetail && page.bubbleDive || undefined }
  })
}

function saveNavigation(stack) {
  try {
    const trail = serializeTrail(stack)
    sessionStorage.setItem(navigationKey, JSON.stringify(trail))
    if (samePath(history.state?.trail, trail)) history.replaceState({ ...history.state, trail }, '')
  } catch { /* Navigation also works when browser storage is unavailable. */ }
}

function samePath(first, second) {
  return first?.length === second.length && second.every((item, i) => item.id === first[i].id)
}

function sourceFor(parentId, page) {
  const parent = document.getElementById(parentId)
  const id = CSS.escape(page.id)
  return parent?.querySelector(`[data-page-id="${id}"], [data-destination="${id}"], .category[data-page="${id}"]`)
    || (page.zoomId && parent?.querySelector('[data-zoom-id="' + CSS.escape(page.zoomId) + '"]'))
}

function FeedPanel({ active }) {
  const panel = useRef(null)
  const [Feed, setFeed] = useState(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!active) return
    panel.current.focus({ preventScroll: true })
    let live = true
    import('./feed.jsx').then(module => { if (live) setFeed(() => module.Feed) })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [active, attempt])
  return <section id="feed-panel" aria-labelledby="feed-tab" tabIndex={0} ref={panel} hidden={!active}>
    {Feed ? <Feed panel={panel} /> : failed && <>Couldn’t load the feed. <button onClick={() => { setFailed(false); setAttempt(i => i + 1) }}>Try again</button></>}
  </section>
}

function App() {
  const [view, setView] = useState(currentView)
  const feed = view === '/feed'
  const settings = view === '/settings'
  const onMap = !feed && !settings
  useEffect(() => { document.title = settings ? 'Settings · rabbithole' : 'rabbithole' }, [settings])
  const [{ pages, stack }, setNavigation] = useState(restoreNavigation)
  const currentStack = useRef(stack)
  useLayoutEffect(() => {
    currentStack.current = stack
    const trail = serializeTrail(stack)
    // A reload can start from a saved trail without any prior browser entries.
    if (!samePath(history.state?.trail, trail)) history.replaceState({ trail }, '')
    const save = () => saveNavigation(stack)
    save()
    window.addEventListener('pagehide', save)
    return () => window.removeEventListener('pagehide', save)
  }, [stack])
  const active = stack.at(-1)
  const parent = stack.at(-2)
  const canGoBack = !feed
  const [passage, setPassage] = useState(null)
  const pendingFocus = useRef(null)

  const open = useCallback((page, trigger) => {
    pendingFocus.current = { forward: true }
    if (trigger) trigger.dataset.destination = page.id
    const source = page.bubbleDive ? (trigger?.matches('.wiki-shell-link') ? trigger.parentElement.querySelector('.section-pack') : trigger?.querySelector('.portrait, .article-pearl') || trigger)
      : trigger?.closest('.gallery-cover') || trigger?.closest('.song')?.querySelector('.song-cover') || trigger?.closest('.song-cover')
    const origin = (page.artDetail || page.bubbleDive) && source?.getBoundingClientRect()
    const coverSrc = page.artDetail && origin && source.querySelector('img')?.currentSrc
    const artPose = page.artDetail && origin?.width ? measureArtwork(source) : null
    const entry = { page, trigger, scroll: window.scrollY, source, origin, coverSrc, artPose }
    const trail = serializeTrail([...currentStack.current, entry])
    if (!samePath(history.state?.trail, trail)) history.pushState({ trail, hasParent: true }, '')
    setPassage(origin?.width || trigger?.matches('.category') ? { entry, returning: false } : null)
    setNavigation(old => ({
      pages: new Map(old.pages).set(page.id, page), stack: [...old.stack, entry],
    }))
  }, [])

  const finishBack = useCallback(() => {
    setPassage(null)
    if (!parent) return
    pendingFocus.current = { trigger: active.trigger?.isConnected ? active.trigger : sourceFor(parent.page.id, active.page), scroll: active.scroll }
    setNavigation(old => {
      if (old.stack.at(-1) !== active) return old
      // A film can appear twice in a trail through a shared cast member.
      // Restore the referring screen's original props along with its focus.
      const stack = old.stack.slice(0, -1)
      const pages = new Map(old.pages).set(parent.page.id, parent.page)
      if (!categories.some(category => category.id === active.page.id) && !stack.some(entry => entry.page.id === active.page.id)) {
        pages.delete(active.page.id)
      }
      return { pages, stack }
    })
  }, [active, parent])

  const retreat = useCallback(() => {
    if (!parent || matchMedia('(prefers-reduced-motion: reduce)').matches) { finishBack(); return }
    if (parent.page.id === home.id) {
      setPassage({ entry: active, returning: true })
      return
    }
    const target = sourceFor(parent.page.id, active.page)
    if (active.page.artDetail && !active.page.bubbleDive) {
      const poster = target?.closest('.song')?.querySelector('.song-cover') || target
      if (poster) {
        setPassage({ entry: active, source: poster, returning: true })
        return
      }
    }
    if (active.page.zoomId) {
      // The parent can rebuild its globe while hidden or after a reload.
      const source = target?.matches('.wiki-shell-link') ? target.parentElement.querySelector('.section-pack') : target?.querySelector('.portrait, .article-pearl') || target
      if (source) {
        setPassage({ entry: { ...active, source }, returning: true })
        return
      }
    }
    if (active.origin?.width && active.source?.isConnected) setPassage({ entry: active, returning: true })
    else finishBack()
  }, [active, parent, finishBack])

  const popPending = useRef(false)
  const back = useCallback(() => {
    if (passage?.returning || popPending.current) return
    if (settings) {
      if (history.state?.fromHome) {
        popPending.current = true
        history.back()
      }
      else window.location.replace('/home')
      return
    }
    if (!parent) { window.location.assign('/'); return }
    if (!history.state?.hasParent) { retreat(); return }
    popPending.current = true
    history.back()
  }, [settings, parent, passage, retreat])

  useLayoutEffect(() => {
    function traverse(event) {
      popPending.current = false
      setView(currentView())
      const trail = event.state?.trail
      if (!Array.isArray(trail)) return
      const here = stack.slice(1).map(entry => entry.page)
      if (samePath(trail, here)) {
        if (passage?.returning) setPassage({ ...passage, returning: false })
        return
      }
      if (currentView() !== '/home') {
        setPassage(null)
        setNavigation(restoreNavigation(trail))
        return
      }
      if (parent && samePath(trail, here.slice(0, -1))) { retreat(); return }
      const restored = restoreNavigation(trail)
      const next = restored.stack.at(-1).page
      if (trail.length === here.length + 1 && samePath(trail.slice(0, -1), here)) {
        const trigger = sourceFor(active.page.id, next)
        open(next, trigger)
        return
      }
      setPassage(null)
      setNavigation(restored)
    }
    window.addEventListener('popstate', traverse)
    return () => window.removeEventListener('popstate', traverse)
  }, [stack, parent, active, feed, passage, retreat, open])

  const homePassage = onMap && parent?.page.id === home.id ? passage : null
  const finishEntry = useCallback(() => {
    if (parent?.page.id === home.id) pendingFocus.current = { forward: true }
    setPassage(null)
  }, [parent])
  useLayoutEffect(() => {
    if (passage?.entry.page.bubbleDive) return
    const source = passage?.source || passage?.entry.source
    if (source?.querySelector('.movie-poster-slot')) return
    source?.classList.add('travelling-cover')
    return () => source?.classList.remove('travelling-cover')
  }, [passage])
  useLayoutEffect(() => {
    const target = pendingFocus.current
    if (!target) return
    const view = document.getElementById(active.page.id)
    const focus = target.forward ? view.querySelector('h2[tabindex]') : target.trigger
    const focusTarget = focus?.isConnected ? focus : view
    if (focusTarget.closest('[inert]')) return
    pendingFocus.current = null
    window.scrollTo(0, target.scroll || 0)
    focusTarget.focus({ preventScroll: true })
  }, [active, passage])

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape' && !event.defaultPrevented && canGoBack && !event.target.closest('input, #view-tabs, .dialkit-root')) {
        event.preventDefault()
        back()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [canGoBack, back])

  function switchView(event) {
    if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    if (event.currentTarget.id === 'map-tab') {
      if (!onMap || parent) history.pushState({ trail: [] }, '', event.currentTarget.pathname)
      pendingFocus.current = { forward: true }
      setPassage(null)
      setView('/home')
      setNavigation(restoreNavigation([]))
      return
    }
    const nextView = event.currentTarget.pathname
    if (view === nextView) return
    history.pushState({ trail: serializeTrail(stack), fromHome: nextView === '/settings' && onMap }, '', nextView)
    setView(nextView)
    if (passage?.returning) finishBack()
    else setPassage(null)
  }

  const showWallControls = onMap && !passage && (active.page.id === 'music' || active.page.id.split('/').at(-1).startsWith('artist-'))
  return <Navigation.Provider value={open}>
    <header className="page-header">
      <nav id="view-tabs" aria-label="Views">
        <a href="/feed" onClick={switchView} id="feed-tab" aria-current={feed ? 'page' : undefined}>Feed</a>
        <a href="/home" onClick={switchView} id="map-tab" aria-current={onMap ? 'page' : undefined}>Home</a>
      </nav>
      <button id="back" type="button" aria-label={settings ? 'Back to Home' : parent ? 'Back to ' + parent.page.label : 'Back to index'}
        inert={!canGoBack} aria-hidden={!canGoBack || undefined} onClick={back}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
          <path d="M10.25 3.5 5.75 8l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {onMap && !parent && <a className="settings-link" href="/settings" onClick={switchView} aria-label="Settings" title="Settings">
        <GearIcon size={18} weight="fill" aria-hidden="true" />
      </a>}
    </header>
    <AlbumWallControls visible={showWallControls}>
      <main>
        {settings && <Settings />}
        <FeedPanel active={feed} />
        <section id="map-panel" aria-labelledby="map-tab" hidden={!onMap}>
          <div id="pages">{Array.from(pages.values(), page => {
            // Lay out the real posters ahead of entry so the camera can reveal
            // the same gallery (and pan position) that the user will interact with.
            const gallery = categories.some(category => category.id === page.id)
            const preview = gallery && onMap && (active.page.id === home.id || (homePassage && page.id === active.page.id))
            // Keep the source grid laid out under the movie so Back starts from
            // the existing camera position, including its scroll and curved columns.
            const underlay = onMap && parent?.page.id === page.id && (Boolean(passage) || (gallery && active.page.artDetail))
            const current = active.page.id === page.id && onMap
            const detail = page.artDetail && (current || (underlay && active.page.bubbleDive))
            const entryIndex = page.artDetail ? stack.findLastIndex(item => item.page.id === page.id) : -1
            const dive = current && page.bubbleDive ? passage : null
            return <section key={page.id} id={page.id} className={'page ' + (gallery ? 'gallery-page' : page.bubbleDive ? 'bubble-page' : page.className || '')} tabIndex={-1}
              aria-label={page.ariaLabel || page.label} hidden={!preview && !underlay && active.page.id !== page.id}
              inert={Boolean(preview || underlay)} aria-hidden={preview || underlay || undefined} data-preview={preview ? '' : undefined}>
              <DetailNavigation.Provider value={entryIndex >= 0 ? {
                active: detail, entry: stack[entryIndex], parentId: stack[entryIndex - 1]?.page.id,
                passage: current ? passage : null, finishEntry, finishBack,
              } : null}>
                {page.bubbleDive
                  ? <BubblePage passage={dive} onEntered={finishEntry} onBack={finishBack}>{page.content}</BubblePage>
                  : page.id === home.id ? <Home passage={homePassage} finishEntry={finishEntry} finishBack={finishBack} /> : page.content}
              </DetailNavigation.Provider></section>
          })}</div>
        </section>
      </main>
    </AlbumWallControls>
    <SearchBar />
  </Navigation.Provider>
}

createRoot(document.getElementById('root')).render(<App />)
