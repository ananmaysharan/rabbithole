import library from './data/letterboxd.json'
import articles from './data/wikipedia.json'
import excerpts from './data/feed-passages.json'
import { enableWikiPanes, sourceNote } from './wikipedia.js'

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

// Give each film a turn before drawing another passage from a longer article.
function makeDeck() {
  const pools = library.watched.filter(movie => articles[movie.id] && excerpts[movie.id]?.passages.length)
    .map(movie => ({ movie, passages: shuffle([...excerpts[movie.id].passages]) }))
  const cards = []
  while (pools.length) {
    shuffle(pools)
    for (let i = pools.length - 1; i >= 0; i--) {
      const pool = pools[i]
      cards.push({ movie: pool.movie, passage: pool.passages.pop() })
      if (!pool.passages.length) pools.splice(i, 1)
    }
  }
  return cards
}

function slide({ movie, passage }, index) {
  const section = document.createElement('div')
  section.className = 'feed-slide'
  const card = document.createElement('article')
  card.className = 'feed-card'
  const header = document.createElement('header')
  if (movie.poster && index % 2 === 0) {
    const image = new Image(64, 96)
    image.alt = movie.title + ' poster'
    image.loading = 'lazy'
    image.onerror = () => image.remove()
    image.src = movie.poster
    header.append(image)
  }
  const labels = document.createElement('div')
  const title = document.createElement('h2')
  title.textContent = movie.title
  const heading = document.createElement('p')
  heading.textContent = passage.section || 'Introduction'
  labels.append(title, heading)
  header.append(labels)
  const text = document.createElement('p')
  text.className = 'feed-passage'
  text.textContent = passage.text
  const source = new URL(articles[movie.id])
  source.searchParams.set('oldid', excerpts[movie.id].revision)
  card.append(header, text, sourceNote(source, passage.section.replaceAll(' ', '_')))
  section.append(card)
  enableWikiPanes(section)
  return section
}

export function populateFeed(panel) {
  if (panel.childElementCount) return
  const deck = makeDeck()
  if (!deck.length) {
    panel.textContent = 'No Wikipedia passages available yet.'
    return
  }

  // Keep only nearby slides mounted. Their positions in the deck also let us
  // recreate older cards when the reader scrolls back.
  const batch = 8
  let start = 0
  function slides(from, count) {
    const fragment = document.createDocumentFragment()
    for (let i = from; i < from + count; i++) fragment.append(slide(deck[i % deck.length], i))
    return fragment
  }
  panel.append(slides(0, batch))
  panel.addEventListener('scroll', () => {
    const height = panel.clientHeight
    if (!height) return
    if (panel.scrollHeight - panel.scrollTop - height < 2 * height) {
      panel.append(slides(start + panel.childElementCount, batch))
      if (panel.childElementCount > 3 * batch) {
        const anchor = panel.children[batch]
        const before = anchor.getBoundingClientRect().top
        for (let i = 0; i < batch; i++) panel.firstElementChild.remove()
        start += batch
        panel.scrollTop += anchor.getBoundingClientRect().top - before
      }
    } else if (start > 0 && panel.scrollTop < 2 * height) {
      const anchor = panel.firstElementChild
      const before = anchor.getBoundingClientRect().top
      start -= batch
      panel.prepend(slides(start, batch))
      for (let i = 0; i < batch; i++) panel.lastElementChild.remove()
      panel.scrollTop += anchor.getBoundingClientRect().top - before
    }
  }, { passive: true })
  panel.addEventListener('keydown', event => {
    const direction = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[event.key]
    if (event.target.closest('.wiki-workspace') || !direction || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    panel.scrollBy(0, direction * panel.clientHeight)
  })
}
