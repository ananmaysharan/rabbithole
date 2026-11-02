import { hierarchy, pack } from 'd3-hierarchy'
import { enterLevel } from './canvas.js'
import library from './data/letterboxd.json'
import filmsByPerson from './data/watched-people.json'
import wikipedia from './data/wikipedia.json'
import { renderSoundtracks } from './soundtracks.js'

function showMovies({ id, label, heading, movies }, trigger) {
  let view = document.getElementById(id)
  if (!view) {
    view = document.querySelector('#movies-template').content.firstElementChild.cloneNode(true)
    view.id = id
    view.setAttribute('aria-label', label)
    const title = view.querySelector('h2')
    if (heading) title.textContent = heading
    else title.remove()
    document.querySelector('#canvas').append(view)
  }
  enterLevel(view, label, trigger)
  const board = view.querySelector('.movie-board')
  if (!board.childElementCount) spreadMovies(board, movies)
}

function renderPeople(list, credits, roleKey, emptyText, movie) {
  const people = new Map()
  for (const credit of credits) {
    if (!people.has(credit.id)) people.set(credit.id, { ...credit, roles: new Set() })
    if (credit[roleKey]) people.get(credit.id).roles.add(credit[roleKey])
  }
  if (!people.size) {
    const empty = document.createElement('li')
    empty.textContent = emptyText
    list.replaceChildren(empty)
    return
  }
  list.replaceChildren(...Array.from(people.values(), person => {
    const card = document.createElement('li')
    const filmIds = filmsByPerson[person.id] ?? []
    const others = library.watched.filter(other => other.id !== movie.id && filmIds.includes(String(other.id)))
    let content = card
    if (others.length) {
      content = document.createElement('button')
      content.type = 'button'
      content.className = 'person-link'
      content.setAttribute('aria-label', `Watched movies with ${person.name}`)
      content.addEventListener('click', () => showMovies({
        id: `person-${person.id}-from-${movie.id}`,
        label: person.name + ' movies',
        heading: person.name,
        movies: [movie, ...others],
      }, content))
      card.append(content)
    }
    const portrait = document.createElement('span')
    portrait.className = 'portrait'
    portrait.setAttribute('aria-hidden', 'true')
    portrait.textContent = person.name.trim().split(/\s+/).filter((_, i, words) =>
      i === 0 || i === words.length - 1).map(word => Array.from(word)[0]).join('')
    if (person.profile_path) {
      const image = posterImage('https://image.tmdb.org/t/p/w185' + person.profile_path, true)
      portrait.append(image)
    }
    const name = document.createElement('span')
    name.textContent = person.name
    name.className = 'person-name'
    content.append(portrait, name)
    if (person.roles.size) {
      const role = document.createElement('small')
      role.textContent = [...person.roles].join(', ')
      content.append(role)
    }
    return card
  }))
}

async function loadCredits(movie, view) {
  const status = view.querySelector('[role="status"]')
  status.textContent = 'Loading credits…'
  try {
    const response = await fetch('./api/credits/' + movie.id + '?v=3')
    if (!response.ok) throw new Error()
    const { cast, crew } = await response.json()
    renderPeople(view.querySelector('.cast-module ul'), cast, 'character', 'No cast listed.', movie)
    const directors = crew.filter(({ job }) => job === 'Director' || job === 'Co-Director')
    renderPeople(view.querySelector('.crew-module ul'), directors, 'job', 'No director listed.', movie)
    status.hidden = true
  } catch {
    status.textContent = 'Couldn’t load the credits. '
    const retry = document.createElement('button')
    retry.textContent = 'Try again'
    retry.onclick = () => loadCredits(movie, view)
    status.append(retry)
  }
}

function showCredits(movie, card) {
  const id = 'credits-' + movie.id
  let view = document.getElementById(id)
  if (!view) {
    view = document.querySelector('#credits-template').content.firstElementChild.cloneNode(true)
    view.id = id
    const heading = view.querySelector('.movie-heading')
    heading.querySelector('h2').textContent = movie.title
    if (wikipedia[movie.id]) {
      const article = view.querySelector('.wiki-tile')
      article.href = wikipedia[movie.id]
      article.hidden = false
    }
    const image = posterImage(movie.poster)
    if (image) heading.prepend(image)
    renderSoundtracks(view.querySelector('.side-modules'), movie.id)
    document.querySelector('#canvas').append(view)
    loadCredits(movie, view)
  }
  enterLevel(view, movie.title + ' credits', card)
}

function posterImage(url, lazy = false) {
  if (!url?.startsWith('https://')) return null
  const image = new Image()
  image.alt = ''
  if (lazy) image.loading = 'lazy'
  image.draggable = false
  image.onerror = () => image.remove()
  image.src = url
  return image
}

function movieCard(movie) {
  const card = document.createElement('button')
  card.className = 'movie'
  card.type = 'button'
  card.setAttribute('aria-label', 'Show cast and crew of ' + movie.title)
  const image = posterImage(movie.poster, true)
  if (image) card.append(image)
  const caption = document.createElement('span')
  caption.textContent = movie.year ? movie.title + ' (' + movie.year + ')' : movie.title
  card.append(caption)
  card.addEventListener('click', () => showCredits(movie, card))
  return card
}

// Search outward for an open spot using the full poster and caption footprint.
function findSpot(placed, width, height, offset) {
  for (let radius = 0; ; radius += 10) {
    const samples = Math.max(1, Math.ceil(2 * Math.PI * radius / 18))
    for (let i = 0; i < samples; i++) {
      const angle = offset + i * 2 * Math.PI / samples
      const x = Math.cos(angle) * radius * 1.25
      const y = Math.sin(angle) * radius
      const fits = placed.every(other =>
        Math.abs(x - other.x) >= (width + other.width) / 2 + 26 ||
        Math.abs(y - other.y) >= (height + other.height) / 2 + 26)
      if (fits) return { x, y, width, height }
    }
  }
}

function spreadMovies(board, movies) {
  const cards = movies.map(movieCard)
  board.append(...cards)
  const sizes = cards.map(card => ({ width: card.offsetWidth, height: card.offsetHeight }))
  const placed = []
  cards.forEach((card, i) => {
    const { width, height } = sizes[i]
    const spot = findSpot(placed, width, height, Number(movies[i].id) % 360 * Math.PI / 180)
    placed.push(spot)
    card.style.left = spot.x + 'px'
    card.style.top = spot.y + 'px'
  })
}

function packButtons(groups, minArea = 0) {
  const root = hierarchy({ children: groups }).sum(group =>
    group.children ? 0 : Math.max(group.count, minArea))
  const layout = pack().size([100, 100]).padding(0)
  for (const { data, x, y, r } of layout(root).leaves()) {
    const { button, label, count } = data
    button.style.left = x + '%'
    button.style.top = y + '%'
    button.style.width = (2 * r) + '%'
    const number = document.createElement('span')
    number.textContent = count
    button.append(number)
    button.setAttribute('aria-label', label + ', ' + count + (count === 1 ? ' item' : ' items'))
  }
}

const counts = { movies: library.watched.length, music: 0, books: 0 }
const categories = Array.from(document.querySelectorAll('#categories .category'), button => {
  const key = button.dataset.level
  const label = button.textContent
  button.addEventListener('click', () => {
    if (key === 'movies') showMovies({ id: key, label, movies: library.watched }, button)
    else enterLevel(document.getElementById(key), label, button)
  })
  return { button, label, count: counts[key] }
})
packButtons(categories, 6)
