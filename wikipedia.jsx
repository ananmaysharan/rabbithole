import { packSections } from './section-packing.js'
import { SphereFace, SphereHeading } from './sphere-face.jsx'
import { mountWikiGlobe, resetGlobeView } from './wiki-globe.js'
import './wiki-sphere.css'
import { Fragment, createElement, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Status, useOpenPage, useResource } from './ui.jsx'

const readableTags = new Set('h1 h2 h3 h4 h5 h6 p ul ol li dl dt dd table caption thead tbody tr th td blockquote i b em strong br sub sup cite'.split(' '))
const omitted = 'section[data-mw-section-id], script, style, link, meta, template, figure, nav, .navbox, .infobox, .sidebar, [hidden]'

function articleSections(html) {
  const template = document.createElement('template')
  template.innerHTML = html
  const roots = []
  const byElement = new Map()
  for (const element of template.content.querySelectorAll('section[data-mw-section-id]')) {
    const heading = element.querySelector(':scope > :is(h1,h2,h3,h4,h5,h6)')
    const isIntro = element.dataset.mwSectionId === '0'
    if (!heading && !isIntro) continue
    const section = {
      id: byElement.size,
      title: heading?.textContent.trim() || 'Introduction',
      element, heading, children: [],
    }
    let parent = element.parentElement
    while (parent && !byElement.has(parent)) parent = parent.parentElement
    const siblings = parent ? byElement.get(parent).children : roots
    siblings.push(section)
    byElement.set(element, section)
  }
  if (!roots.length) throw new Error('Missing Wikipedia sections')
  return roots
}

function articleTitle(url) {
  return decodeURIComponent(url.pathname.slice('/wiki/'.length)).replaceAll('_', ' ')
}

async function fetchSections(href, signal) {
  const url = new URL(href)
  const revision = url.searchParams.get('oldid')
  const route = revision && /^\d+$/.test(revision) ? 'revision/' + revision : 'page/' + encodeURIComponent(articleTitle(url).replaceAll(' ', '_'))
  const response = await fetch(url.origin + '/w/rest.php/v1/' + route + '/html', {
    credentials: 'omit', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error('Wikipedia unavailable')
  return articleSections(await response.text())
}

// Both sizes of the Wikipedia globe subscribe to one article, including
// requests that are still in flight when the user enters it.
const articles = new Map()
function withoutCastSections(sections) {
  return sections.filter(section => !/^(?:(?:main|principal|ensemble|voice|original) )?cast\b|^characters (?:and|&) cast$/i.test(section.title))
    .map(section => ({ ...section, children: withoutCastSections(section.children) }))
}

function articleStore(url) {
  if (articles.has(url)) return articles.get(url)
  const listeners = new Set()
  let snapshot = {}, pending = false
  function update(next) {
    snapshot = next
    listeners.forEach(notify => notify())
  }
  async function load() {
    if (snapshot.data || pending) return
    pending = true
    update({})
    try {
      const sections = await fetchSections(url)
      const data = withoutCastSections(sections)
      update({ data, packed: packSections(data) })
    } catch {
      update({ error: true })
    } finally { pending = false }
  }
  const store = {
    subscribe(notify) { listeners.add(notify); return () => listeners.delete(notify) },
    read: () => snapshot, load,
  }
  articles.set(url, store)
  return store
}

function useArticle(url) {
  const store = articleStore(url)
  const snapshot = useSyncExternalStore(store.subscribe, store.read)
  useEffect(() => { store.load() }, [store])
  return { ...snapshot, retry: store.load }
}

// Convert only the readable parts of the external article into React elements.
function readableNode(node, base, key, renderLink) {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent
  if (node.nodeType !== Node.ELEMENT_NODE || node.matches(omitted)) return null
  let tag = Fragment
  const props = { key }
  if (node.localName === 'a' && node.hasAttribute('href')) {
    const url = URL.parse(node.getAttribute('href'), base)
    if (url && ['https:', 'http:'].includes(url.protocol)) {
      tag = 'a'
      Object.assign(props, { href: url.href, target: '_blank', rel: 'noopener noreferrer' })
    }
  } else if (readableTags.has(node.localName)) {
    tag = node.localName
    if (node.matches('td, th')) Object.assign(props, { colSpan: node.colSpan, rowSpan: node.rowSpan })
  }
  if (node.id) {
    if (tag === Fragment) tag = 'span'
    props['data-wiki-anchor'] = node.id
  }
  if (tag === 'br') return createElement(tag, props)
  const children = Array.from(node.childNodes, (child, i) => readableNode(child, base, i, renderLink))
  if (tag === 'a' && renderLink) return renderLink(props.href, children, key)
  return createElement(tag, props, children)
}

function SectionText({ section, url, depth }) {
  const Tag = 'h' + Math.min(depth || 2, 6)
  return <>
    {depth && section.heading && <Tag data-wiki-anchor={section.heading.id}>{section.title}</Tag>}
    {Array.from(section.element.childNodes, (child, i) => child !== section.heading && readableNode(child, url, i))}
    {section.children.map(child => <SectionText key={child.id} section={child} url={url} depth={(depth ?? 2) + 1} />)}
  </>
}

export async function fetchPublication(endpoint, signal) {
  const response = await fetch(endpoint, { signal })
  if (!response.ok) throw new Error('Article unavailable')
  const page = await response.json()
  if (page.html) {
    const template = document.createElement('template')
    template.innerHTML = page.html
    page.nodes = [...template.content.childNodes]
  }
  return page
}

export function PublicationText({ publication }) {
  const { article, endpoint } = publication
  const resource = useResource(fetchPublication, endpoint)
  const page = resource.data
  if (page?.nodes || page?.pdf) return <PublicationBody article={article} page={page} />
  const preview = page?.preview || article.description.replace(/\s*\(\[.*?\]\(https?:.*$/, '')
  return <>
    <p><a href={article.url} target="_blank" rel="noopener noreferrer" data-publisher-original>{article.publisher}</a></p>
    {!page && !resource.error ? <p role="status">Loading article…</p>
      : <>{preview && <p>{preview}</p>}
        <p>Continue reading on <a href={article.url} target="_blank" rel="noopener noreferrer" data-publisher-original>{article.publisher}</a>.</p></>}
  </>
}

export function PublicationBody({ article, page }) {
  return <>
    <p><a href={article.url} target="_blank" rel="noopener noreferrer" data-publisher-original>{article.publisher}</a></p>
    {page.byline && <p>{page.byline}</p>}
    <PublicationContent article={article} page={page} />
  </>
}

export function PublicationContent({ article, page, renderLink }) {
  return page.pdf ? <iframe className="reading-pdf" title={article.title} src={page.pdf} /> :
    page.nodes.map((node, i) => readableNode(node, article.url, i, renderLink))
}

export function WikipediaText({ href, reader }) {
  const url = new URL(href)
  const resource = useResource(fetchSections, href)
  useLayoutEffect(() => {
    if (!resource.data || !url.hash) return
    const anchor = reader.current.querySelector('[data-wiki-anchor="' + CSS.escape(decodeURIComponent(url.hash.slice(1))) + '"]')
    if (anchor) reader.current.scrollTop += anchor.getBoundingClientRect().top - reader.current.getBoundingClientRect().top
  }, [resource.data, href, reader])
  return resource.data ? resource.data.map(section => <SectionText key={section.id} section={section} url={href} depth={3} />)
    : <Status resource={resource} loading="Loading article…" error="Couldn’t load the article." />
}

function Pane({ href, publication, index, close }) {
  const title = publication?.article.title || articleTitle(new URL(href))
  const dismiss = useRef(null)
  const reader = useRef(null)
  useLayoutEffect(() => { dismiss.current.focus({ preventScroll: true }) }, [])
  return <section className="wiki-pane" data-pane={index} aria-label={title}>
    <header><h2>{title}</h2><button ref={dismiss} aria-label={'Close ' + title} onClick={() => close(index)}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
        <path d="m4 4 8 8m0-8-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button></header>
    <article className="wiki-reader" ref={reader}>{publication ? <PublicationText publication={publication} />
      : <WikipediaText href={href} reader={reader} />}</article>
  </section>
}

export function WikiWorkspace({ children, sectionReader = false, publications }) {
  const [panes, setPanes] = useState([])
  const workspace = useRef(null)
  const sequence = useRef(0)
  const focus = useRef(null)
  const previous = useRef(null)
  function rememberLayout() {
    const origin = workspace.current.firstElementChild
    const content = origin.firstElementChild
    if (!content) return
    previous.current = {
      left: (sectionReader ? origin : content).getBoundingClientRect().left,
      bubbleLeft: origin.querySelector('.sphere-heading')?.getBoundingClientRect().left,
    }
  }
  function close(index) {
    if (index === 0) rememberLayout()
    focus.current = panes[index].trigger
    setPanes(panes.slice(0, index))
  }
  useLayoutEffect(() => {
    const host = workspace.current
    const viewport = host.closest('.bubble-viewport')
    const opening = !focus.current && panes.length > 0
    const scroller = viewport || host
    if (focus.current) {
      const trigger = focus.current
      trigger.focus({ preventScroll: true })
      if (panes.length) {
        const target = trigger.closest('.wiki-pane') || trigger
        const box = target.getBoundingClientRect(), view = scroller.getBoundingClientRect()
        if (box.left < view.left) scroller.scrollLeft += box.left - view.left - 12
        else if (box.right > view.right) scroller.scrollLeft += box.right - view.right + 12
      }
      focus.current = null
    } else if (panes.length) {
      const right = host.lastElementChild.getBoundingClientRect().right
      const edge = scroller.getBoundingClientRect().left + scroller.clientWidth - 12
      if (right > edge) scroller.scrollLeft += right - edge
    }
    const before = previous.current
    previous.current = null
    if (!before || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const origin = host.firstElementChild
    const heading = origin.querySelector('.sphere-heading')
    const anchor = sectionReader ? origin : origin.firstElementChild
    const slide = before.left - anchor.getBoundingClientRect().left
    const timing = { duration: 520, easing: 'cubic-bezier(.35,0,.2,1)' }
    const animations = []
    function move(element, distance) {
      if (Math.abs(distance) < .5) return
      animations.push(element.animate([{ transform: `translateX(${distance}px)` }, { transform: 'none' }], timing))
    }
    const bubbleOffset = heading && before.bubbleLeft - heading.getBoundingClientRect().left - slide
    // Keep the scrollport stationary, including when a sticky pane is mid-slide.
    for (const child of host.children) move(child === origin ? anchor : child, slide)
    if (heading) move(heading, bubbleOffset)
    if (opening) {
      // A wide viewport or a replacement link may already have room for this pane.
      // Give it a short arrival even when the reader barely needs to pan.
      const inset = Math.max(0, 32 - Math.abs(slide))
      animations.push(host.lastElementChild.animate([
        { opacity: 0, translate: `${inset}px` }, { opacity: 1, translate: '0px' },
      ], timing))
    }
    return () => animations.forEach(animation => animation.cancel())
  }, [panes, sectionReader])
  function openLink(event) {
    const link = event.target.closest('a[href]')
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const url = new URL(link.href)
    if (link.hasAttribute('data-publisher-original')) return
    const publication = publications?.get(url.href)
    if (!publication && (url.protocol !== 'https:' || !/^[a-z0-9-]+\.wikipedia\.org$/.test(url.hostname) || !url.pathname.startsWith('/wiki/'))) return
    event.preventDefault()
    rememberLayout()
    const parent = link.closest('[data-pane]')
    const index = parent ? Number(parent.dataset.pane) + 1 : 0
    setPanes([...panes.slice(0, index), { key: ++sequence.current, href: url.href, publication, trigger: link }])
  }
  return <div ref={workspace} className={sectionReader ? 'wiki-workspace section-workspace' : panes.length ? 'wiki-workspace' : 'wiki-closed'} data-expanded={panes.length ? '' : undefined} onClick={openLink} onKeyDown={e => {
    if (e.key !== 'Escape' || !panes.length) return
    e.stopPropagation()
    const pane = e.target.closest('[data-pane]')
    close(pane ? Number(pane.dataset.pane) : panes.length - 1)
  }}>
    <div className={sectionReader || panes.length ? 'wiki-origin' : 'wiki-closed'}>{children}</div>
    {panes.map((pane, i) => <Pane key={pane.key} href={pane.href} publication={pane.publication} index={i} close={close} />)}
  </div>
}

export function wikiPage(movie, url, sectionId, title) {
  if (sectionId == null) return { bubbleDive: true, id: 'wikipedia-' + movie.id, zoomId: url, label: 'Wikipedia', content: <Wikipedia movie={movie} url={url} /> }
  return { bubbleDive: true, id: 'wikipedia-' + movie.id + '-section-' + sectionId, label: title, zoomId: url + '#section-' + sectionId,
    content: <ArticleSection movie={movie} url={url} sectionId={Number(sectionId)} title={title} /> }
}

function ArticleSection({ movie, url, sectionId, title }) {
  const open = useOpenPage()
  const resource = useArticle(url)
  if (!resource.data) return <Status resource={resource} loading="Loading section…" error="Couldn’t load the Wikipedia section." />
  function find(sections) {
    for (const section of sections) {
      if (section.id === sectionId && section.title === title) return section
      const child = find(section.children)
      if (child) return child
    }
  }
  const section = find(resource.data)
  if (!section) return <p>This section is no longer in the article.</p>
  // IDs follow article order. Nested headings are already part of the prose.
  const next = resource.data.find(root => root.id > section.id)
  return <WikiWorkspace sectionReader><SphereHeading zoomId={url + '#section-' + section.id}>{section.title}</SphereHeading>
    <article className="wiki-reader"><SectionText section={section} url={url} /></article>
    {next && <button type="button" className="wiki-next-section"
      aria-label={'Next section: ' + next.title} data-zoom-id={url + '#section-' + next.id}
      onClick={event => open(wikiPage(movie, url, next.id, next.title), event.currentTarget)}>
      <span className="pearl-tile">
        <SphereFace label={next.title}><span className="bubble-label">{next.title}</span></SphereFace>
      </span>
    </button>}
  </WikiWorkspace>
}

function SectionGlobe({ packed, url, onSelect, expanded = false }) {
  const host = useRef(null)
  useLayoutEffect(() => {
    if (!packed?.length) return
    const el = host.current
    let stop
    // Navigation keeps old pages mounted. Release their textures when hidden.
    const observer = new ResizeObserver(() => {
      if (el.clientWidth && !stop) stop = mountWikiGlobe(el, packed, expanded)
      else if (!el.clientWidth && stop) { stop(); stop = null }
    })
    observer.observe(el)
    return () => { observer.disconnect(); stop?.() }
  }, [packed, expanded])
  return <span ref={host} data-zoom-id={url} className={expanded ? 'wiki-globe section-pack' : 'section-pack'}
    role="group" aria-label="Article sections">
    <canvas aria-hidden="true" />
    {packed?.map(({ section, fallback }) =>
      <button type="button" key={section.id} className="section-pearl" data-zoom-id={url + '#section-' + section.id} title={section.title}
        style={{ left: (fallback.x + 1) * 50 + '%', top: (1 + fallback.y) * 50 + '%', width: fallback.radius * 100 + '%',
          '--label-size': Math.min(16, 150 / Math.max(1, ...section.title.split(/[\s-]+/).map(word => word.length))) + 'cqi' }}
        onClick={e => onSelect(section, e.currentTarget)}>
        <span className="section-inscription">{section.title}</span>
      </button>)}
  </span>
}

// A small white Wikipedia "W" that opens the article's sections, in place of the section globe.
export function WikipediaMark({ movie, url }) {
  const open = useOpenPage()
  const article = useArticle(url)
  return <button type="button" className="wikipedia-mark" aria-label="Wikipedia" title="Wikipedia"
    onClick={event => {
      resetGlobeView(article.packed)
      open(wikiPage(movie, url), event.currentTarget)
    }}>W</button>
}

export function WikipediaBubble({ movie, url }) {
  const open = useOpenPage()
  const article = useArticle(url)
  return <div className="detail-bubble wiki-container">
    <button type="button" className="wiki-shell-link" aria-label="Wikipedia"
      onClick={e => {
        resetGlobeView(article.packed)
        open(wikiPage(movie, url), e.currentTarget)
      }} />
    <SectionGlobe url={url} packed={article.packed}
      onSelect={(section, button) => open(wikiPage(movie, url, section.id, section.title), button)} />
  </div>
}

function Wikipedia({ movie, url }) {
  const open = useOpenPage()
  const resource = useArticle(url)
  return <WikiWorkspace>
    <SectionGlobe url={url} expanded packed={resource.packed} onSelect={(section, button) => open(wikiPage(movie, url, section.id, section.title), button)} />
    {!resource.data && <Status resource={resource} loading="Loading sections…" error="Couldn’t load the Wikipedia sections." />}
  </WikiWorkspace>
}
