import { directors } from './credits.js'
import { hierarchy, pack } from 'd3-hierarchy'
import { openPage, showGrid } from './pages.js'
import { openWikipedia } from './wikipedia.js'
import library from './data/letterboxd.json'
import { openMusic, songCount } from './music.js'
import filmsByPerson from './data/watched-people.json'
import wikipedia from './data/wikipedia.json'
import { renderSoundtracks } from './soundtracks.js'

function groupPeople(credits, roleKey) {
  const people = new Map()
  for (const credit of credits) {
    if (!people.has(credit.id)) people.set(credit.id, { ...credit, roles: new Set() })
    if (credit[roleKey]) people.get(credit.id).roles.add(credit[roleKey])
  }
  return [...people.values()]
}

function renderPeople(list, people, emptyText, movie) {
  if (!people.length) {
    const empty = document.createElement('li')
    empty.textContent = emptyText
    list.replaceChildren(empty)
    return
  }
  list.replaceChildren(...people.map(person => {
    const card = document.createElement('li')
    const filmIds = filmsByPerson[person.id] ?? []
    const others = library.watched.filter(other => other.id !== movie.id && filmIds.includes(String(other.id)))
    let content = card
    if (others.length) {
      content = document.createElement('button')
      content.type = 'button'
      content.className = 'person-link'
      content.setAttribute('aria-label', `Watched movies with ${person.name}`)
      content.addEventListener('click', () => showGrid({
        id: `person-${person.id}-from-${movie.id}`,
        label: person.name + ' movies',
        heading: person.name,
        items: [movie, ...others],
        renderCard: movieCard,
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

function renderCast(view, cast, movie) {
  const people = groupPeople(cast, 'character')
  renderPeople(view.querySelector('.cast-module ul'), people.slice(0, 8), 'No cast listed.', movie)
  const more = view.querySelector('.cast-more')
  more.hidden = people.length <= 8
  more.onclick = () => showGrid({
    id: 'cast-' + movie.id,
    label: movie.title + ' cast',
    heading: 'Cast',
    items: people,
    renderList(items) {
      const list = document.createElement('ul')
      list.className = 'people-grid'
      renderPeople(list, items, 'No cast listed.', movie)
      return list
    },
  }, more)
}

async function loadCredits(movie, view) {
  const status = view.querySelector('[role="status"]')
  status.textContent = 'Loading credits…'
  try {
    const response = await fetch('./api/credits/' + movie.id + '?v=3')
    if (!response.ok) throw new Error()
    const { cast, crew } = await response.json()
    renderCast(view, cast, movie)
    renderPeople(view.querySelector('.crew-module ul'), groupPeople(directors(crew), 'job'), 'No director listed.', movie)
    status.hidden = true
  } catch {
    status.textContent = 'Couldn’t load the credits. '
    const retry = document.createElement('button')
    retry.textContent = 'Try again'
    retry.onclick = () => loadCredits(movie, view)
    status.append(retry)
  }
}

function movieCaption(movie) {
  return movie.year ? movie.title + ' (' + movie.year + ')' : movie.title
}

function showCredits(movie, card) {
  const id = 'credits-' + movie.id
  let view = document.getElementById(id)
  if (!view) {
    view = document.querySelector('#credits-template').content.firstElementChild.cloneNode(true)
    view.id = id
    const heading = view.querySelector('.movie-heading')
    heading.querySelector('h2').textContent = movieCaption(movie)
    if (wikipedia[movie.id]) {
      const article = view.querySelector('.wiki-tile')
      article.onclick = () => openWikipedia(movie, wikipedia[movie.id], article)
      article.hidden = false
    }
    const image = posterImage(movie.poster)
    if (image) heading.prepend(image)
    renderSoundtracks(view.querySelector('.side-modules'), movie.id)
    document.querySelector('#pages').append(view)
    loadCredits(movie, view)
  }
  view.querySelector('.grid-heading').textContent = card.closest('.page').querySelector('.grid-heading').textContent
  openPage(view, movie.title, card)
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
  card.className = 'grid-card movie'
  card.type = 'button'
  card.setAttribute('aria-label', 'Show cast and crew of ' + movie.title)
  const image = posterImage(movie.poster, true)
  if (image) card.append(image)
  const caption = document.createElement('span')
  caption.textContent = movieCaption(movie)
  card.append(caption)
  card.addEventListener('click', () => showCredits(movie, card))
  return card
}

const counts = { movies: library.watched.length, music: songCount }
const buttons = [...document.querySelectorAll('#categories .category')]
const baseArea = Math.max(6, Math.max(...Object.values(counts)) * 0.035)
const root = hierarchy({ children: buttons.map(button => ({ button, count: counts[button.dataset.page] })) })
  .sum(group => group.children ? 0 : group.count + baseArea)
for (const { data, x, y, r } of pack().size([100, 100]).padding(0)(root).leaves()) {
  const button = data.button
  button.style.left = x + '%'
  button.style.top = y + '%'
  button.style.width = 2 * r + '%'
  const key = button.dataset.page
  const label = button.textContent
  const number = document.createElement('small')
  number.textContent = counts[key]
  button.append(number)
  const noun = key === 'music' ? 'song' : 'movie'
  number.title = counts[key] + ' ' + noun + (counts[key] === 1 ? '' : 's')
  button.setAttribute('aria-label', label + ', ' + number.title)
  button.addEventListener('click', () => {
    if (key === 'movies') showGrid({ id: key, label, heading: label, items: library.watched, renderCard: movieCard }, button)
    else openMusic(button)
  })
}
