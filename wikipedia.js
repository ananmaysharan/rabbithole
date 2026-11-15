import { showGrid } from './pages.js'

const readableTags = new Set('p ul ol li dl dt dd table caption thead tbody tr th td blockquote i b em strong br sub sup cite'.split(' '))
const omitted = 'section[data-mw-section-id], script, style, link, meta, template, figure, nav, .navbox, .infobox, .sidebar, [hidden]'

function copyText(node, parent, articleUrl) {
  if (node.nodeType === Node.TEXT_NODE) {
    parent.append(node.textContent)
    return
  }
  if (node.nodeType !== Node.ELEMENT_NODE || node.matches(omitted)) return

  let element
  if (node.localName === 'a' && node.hasAttribute('href')) {
    const url = URL.parse(node.getAttribute('href'), articleUrl)
    if (url && ['https:', 'http:'].includes(url.protocol)) {
      element = document.createElement('a')
      element.href = url.href
      element.target = '_blank'
      element.rel = 'noopener noreferrer'
    }
  } else if (readableTags.has(node.localName)) {
    element = document.createElement(node.localName)
    if (node.matches('td, th')) {
      element.colSpan = node.colSpan
      element.rowSpan = node.rowSpan
    }
  }
  if (!element && node.id) element = document.createElement('span')
  if (element) {
    if (node.id) element.dataset.wikiAnchor = node.id
    parent.append(element)
  }
  for (const child of node.childNodes) copyText(child, element || parent, articleUrl)
}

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

export function sourceNote(articleUrl, anchor) {
  const note = document.createElement('p')
  note.className = 'wiki-source'
  const source = document.createElement('a')
  const url = new URL(articleUrl)
  if (anchor) url.hash = anchor
  source.href = url.href
  source.textContent = 'Wikipedia contributors'
  const license = document.createElement('a')
  license.href = 'https://creativecommons.org/licenses/by-sa/4.0/'
  license.textContent = 'CC BY-SA 4.0'
  for (const link of [source, license]) {
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
  }
  note.append(source, ' · ', license)
  return note
}

function articleTitle(url) {
  return decodeURIComponent(url.pathname.slice('/wiki/'.length)).replaceAll('_', ' ')
}

async function fetchSections(url, signal) {
  const revision = url.searchParams.get('oldid')
  const route = revision && /^\d+$/.test(revision) ? 'revision/' + revision : 'page/' + encodeURIComponent(articleTitle(url).replaceAll(' ', '_'))
  const response = await fetch(url.origin + '/w/rest.php/v1/' + route + '/html', {
    credentials: 'omit', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error('Wikipedia unavailable')
  return articleSections(await response.text())
}

function appendSection(parent, section, url, depth) {
  if (section.heading) {
    const heading = document.createElement('h' + Math.min(depth, 6))
    heading.textContent = section.title
    heading.dataset.wikiAnchor = section.heading.id
    parent.append(heading)
  }
  for (const child of section.element.childNodes) {
    if (child !== section.heading) copyText(child, parent, url)
  }
  for (const child of section.children) appendSection(parent, child, url, depth + 1)
}

export function enableWikiPanes(container) {
  let workspace
  let origin
  const panes = []

  function removeFrom(index) {
    for (const pane of panes.splice(index)) {
      pane.controller.abort()
      pane.element.remove()
    }
  }

  function close(index) {
    const trigger = panes[index].trigger
    removeFrom(index)
    if (!panes.length) {
      workspace.replaceWith(...origin.childNodes)
      workspace = null
      container.classList.remove('wiki-open')
    }
    trigger.focus({ preventScroll: true })
    trigger.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  container.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !panes.length) return
    event.stopPropagation()
    const index = panes.findIndex(pane => pane.element.contains(event.target))
    close(index < 0 ? panes.length - 1 : index)
  })

  container.addEventListener('click', event => {
    const link = event.target.closest('a[href]')
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const url = new URL(link.href)
    if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.wikipedia\.org$/.test(url.hostname) || !url.pathname.startsWith('/wiki/')) return
    event.preventDefault()
    if (!workspace) {
      const previousY = link.getBoundingClientRect().top
      workspace = document.createElement('div')
      workspace.className = 'wiki-workspace'
      origin = document.createElement('div')
      origin.className = 'wiki-origin'
      origin.append(...container.childNodes)
      workspace.append(origin)
      container.append(workspace)
      container.classList.add('wiki-open')
      origin.scrollTop += link.getBoundingClientRect().top - previousY
    }
    const index = 1 + panes.findIndex(pane => pane.element.contains(link))
    removeFrom(index)
    const pane = document.createElement('section')
    pane.className = 'wiki-pane'
    const title = articleTitle(url)
    pane.setAttribute('aria-label', title)
    const header = document.createElement('header')
    const heading = document.createElement('h2')
    heading.textContent = title
    const dismiss = document.createElement('button')
    dismiss.type = 'button'
    dismiss.textContent = '×'
    dismiss.setAttribute('aria-label', 'Close ' + title)
    dismiss.onclick = () => close(index)
    header.append(heading, dismiss)
    const reader = document.createElement('article')
    reader.className = 'wiki-reader'
    pane.append(header, reader)
    const controller = new AbortController()
    panes.push({ element: pane, controller, trigger: link })
    workspace.append(pane)
    dismiss.focus({ preventScroll: true })
    workspace.scrollLeft = workspace.scrollWidth
    async function load() {
      const status = document.createElement('p')
      status.setAttribute('role', 'status')
      status.textContent = 'Loading article…'
      reader.replaceChildren(status)
      try {
        const sections = await fetchSections(url, controller.signal)
        if (controller.signal.aborted) return
        const text = document.createDocumentFragment()
        for (const section of sections) appendSection(text, section, url, 3)
        reader.replaceChildren(text, sourceNote(url))
        if (url.hash) {
          const anchor = reader.querySelector('[data-wiki-anchor="' + CSS.escape(decodeURIComponent(url.hash.slice(1))) + '"]')
          if (anchor) reader.scrollTop += anchor.getBoundingClientRect().top - reader.getBoundingClientRect().top
        }
      } catch {
        if (controller.signal.aborted) return
        const retry = document.createElement('button')
        retry.type = 'button'
        retry.textContent = 'Try again'
        retry.onclick = load
        status.replaceChildren('Couldn’t load the article. ', retry)
      }
    }
    load()
  })
}

export function openWikipedia(movie, articleUrl, trigger) {
  const id = 'wikipedia-' + movie.id

  function sectionTile(section) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'credits-module source-tile'
    button.textContent = section.title
    button.onclick = () => {
      const view = showGrid({
        id: id + '-section-' + section.id,
        label: movie.title + ' · ' + section.title,
        heading: section.title,
        items: section.children,
        renderCard: sectionTile,
      }, button)
      if (view.querySelector('.wiki-reader')) return
      const reader = document.createElement('article')
      reader.className = 'wiki-reader'
      for (const child of section.element.childNodes) {
        if (child !== section.heading) copyText(child, reader, articleUrl)
      }
      view.querySelector('.media-grid').before(reader)
      view.append(sourceNote(articleUrl, section.heading?.id))
      enableWikiPanes(view)
    }
    return button
  }

  const view = showGrid({
    id, label: movie.title + ' Wikipedia sections', heading: 'Wikipedia', items: [], renderCard: sectionTile,
  }, trigger)
  if (view.querySelector('.wiki-source')) return
  const grid = view.querySelector('.media-grid')
  const status = document.createElement('p')
  status.setAttribute('role', 'status')
  grid.before(status)
  view.append(sourceNote(articleUrl))
  enableWikiPanes(view)

  async function load() {
    status.textContent = 'Loading sections…'
    try {
      const sections = await fetchSections(new URL(articleUrl))
      grid.replaceChildren(...sections.map(sectionTile))
      status.remove()
    } catch {
      const retry = document.createElement('button')
      retry.type = 'button'
      retry.textContent = 'Try again'
      retry.onclick = load
      status.replaceChildren('Couldn’t load the Wikipedia sections. ', retry)
    }
  }
  load()
}
