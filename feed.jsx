import { memo, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Artwork } from './ui.jsx'
import { publicationsFor } from './reading-library.js'
import { WikiWorkspace } from './wikipedia.jsx'
import library from './data/letterboxd.json'
import articles from './data/wikipedia.json'
const excerpts = import.meta.glob('./data/feed-passages.json', { eager: true, import: 'default' })['./data/feed-passages.json'] || {}

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

function lastWatchDate(movie) {
  return (movie.diary || []).reduce((latest, entry) =>
    entry.watched > latest ? entry.watched : latest, '')
}

// Each round gives every eligible film one card. Usually choose among the
// four most recent watches left in the round; every fourth pick can be any film.
function makeDeck(itemsFor) {
  const pools = library.watched.map(movie => ({
    movie, watched: lastWatchDate(movie), items: shuffle(itemsFor(movie)),
  })).filter(pool => pool.items.length).sort((a, b) => b.watched.localeCompare(a.watched))
  const cards = []
  for (;;) {
    const round = pools.filter(pool => pool.items.length)
    if (!round.length) break
    for (let pick = 0; round.length; pick++) {
      const choices = pick % 4 === 3 ? round.length : Math.min(4, round.length)
      const index = Math.floor(Math.random() * choices)
      const [pool] = round.splice(index, 1)
      cards.push({ movie: pool.movie, ...pool.items.pop() })
    }
  }
  return cards
}

function makeDecks() {
  const publications = makeDeck(movie => [...publicationsFor(movie).values()].map(publication => ({ publication })))
  const wikipedia = makeDeck(movie => articles[movie.id]
    ? (excerpts[movie.id]?.passages || []).map(passage => ({ passage })) : [])
  return [publications, wikipedia].filter(deck => deck.length)
}

function FilmHeader({ movie, children }) {
  return <header><Artwork src={movie.poster} alt={movie.title + ' poster'} width={64} height={96} />
    <div><h2>{movie.title}</h2>{children}</div></header>
}

function ReadingCard({ movie, publication }) {
  const { article, endpoint } = publication
  const card = useRef(null)
  const [excerpt, setExcerpt] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      fetch(endpoint, { signal: controller.signal }).then(async response => {
        if (!response.ok) return
        const page = await response.json()
        const text = (page.excerpt || page.preview || '').trim()
        const words = text.split(/\s+/)
        if (!controller.signal.aborted) setExcerpt(words.length > 45 ? words.slice(0, 45).join(' ') + '…' : text)
      }).catch(() => {}) // The saved article description is available offline.
    }, { root: card.current.closest('#feed-panel'), rootMargin: '100% 0px' })
    observer.observe(card.current)
    return () => { controller.abort(); observer.disconnect() }
  }, [endpoint])
  return <WikiWorkspace publications={publicationsFor(movie)}><article className="feed-card" ref={card}>
    <a className="feed-reading-link" href={article.url} aria-label={'Read ' + article.title + ' in ' + article.publisher}>
      <FilmHeader movie={movie}><p>{article.publisher}</p></FilmHeader>
      <h3>{article.title}</h3>
      <p className="feed-passage">{excerpt || article.description.replace(/\s*\(\[.*?\]\(https?:.*$/, '')}</p>
    </a>
  </article></WikiWorkspace>
}

const Slide = memo(function Slide({ item }) {
  const { movie, passage, publication } = item
  if (publication) return <div className="feed-slide"><ReadingCard movie={movie} publication={publication} /></div>
  const source = new URL(articles[movie.id])
  source.searchParams.set('oldid', excerpts[movie.id].revision)
  source.hash = passage.section.replaceAll(' ', '_')
  return <div className="feed-slide"><WikiWorkspace><article className="feed-card">
    <FilmHeader movie={movie}><p><a href={source.href}>{passage.section || 'Introduction'}</a></p></FilmHeader>
    <p className="feed-passage">{passage.text}</p>
  </article></WikiWorkspace></div>
})

const batch = 8
export function Feed({ panel }) {
  const [decks] = useState(makeDecks)
  const [range, setRange] = useState({ start: 0, end: batch })
  useEffect(() => {
    const element = panel.current
    function onScroll() {
      const height = element.clientHeight
      if (!height || !decks.length) return
      const { start, end } = range
      let next, anchor
      if (element.scrollHeight - element.scrollTop - height < 2 * height) {
        const trim = end - start >= 3 * batch
        next = { start: trim ? start + batch : start, end: end + batch }
        if (trim) anchor = element.children[batch]
      } else if (start > 0 && element.scrollTop < 2 * height) {
        anchor = element.firstElementChild
        next = { start: start - batch, end: end - batch }
      } else return
      const before = anchor?.getBoundingClientRect().top
      flushSync(() => setRange(next))
      if (anchor) element.scrollTop += anchor.getBoundingClientRect().top - before
    }
    function onKey(event) {
      const direction = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[event.key]
      if (!direction || event.target.closest('.wiki-workspace') || event.altKey || event.ctrlKey || event.metaKey) return
      event.preventDefault()
      element.scrollBy(0, direction * element.clientHeight)
    }
    element.addEventListener('scroll', onScroll, { passive: true })
    element.addEventListener('keydown', onKey)
    return () => {
      element.removeEventListener('scroll', onScroll)
      element.removeEventListener('keydown', onKey)
    }
  }, [decks, panel, range])
  if (!decks.length) return 'No feed items available yet.'
  return Array.from({ length: range.end - range.start }, (_, i) => {
    const index = range.start + i
    const deck = decks[index % decks.length]
    return <Slide key={index} item={deck[Math.floor(index / decks.length) % deck.length]} />
  })
}
