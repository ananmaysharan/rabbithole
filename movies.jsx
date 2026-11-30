import { useEffect } from 'react'
import { DetailBubble, DetailScene } from './detail.jsx'
import { PersonPortrait, SphereHeading } from './sphere-face.jsx'
import { Status, useOpenPage, useResource } from './ui.jsx'
import { CoverGallery, CoverCard } from './cover-gallery.jsx'
import { directors } from './credits.js'
import { WikipediaBubble, WikiWorkspace, wikiPage } from './wikipedia.jsx'
import { soundtrackPage } from './music.jsx'
import library from './data/letterboxd.json'
import filmsByPerson from './data/watched-people.json'
import wikipedia from './data/wikipedia.json'
import soundtrackIndex from './data/soundtracks.json'

import { publicationsFor } from './reading-library.js'

function ReadingDescription({ article }) {
  const citation = article.description.match(/\s*\(\[([^\]]+)\]\((https?:\/\/[^\s]+?)\)\)\s*$/)
  if (!citation) return <p>{article.description}</p>
  const differentSource = citation[2].replace(/\/$/, '') !== article.url.replace(/\/$/, '')
  return <p>{article.description.slice(0, citation.index)}{differentSource && <> (<a className="reading-source"
    href={citation[2]} target="_blank" rel="noopener noreferrer">{citation[1]}</a>)</>}</p>
}

function readingPage(movie) {
  const publications = publicationsFor(movie)
  return { id: 'credits-' + movie.id + '/Reading', label: 'Reading', zoomId: 'Reading', bubbleDive: true,
    content: <WikiWorkspace sectionReader publications={publications}><SphereHeading zoomId="Reading">Reading</SphereHeading>
      <article className="wiki-reader"><ul className="film-reading">{[...publications.values()].map(({ article }) =>
      <li key={article.url}>
        <a href={article.url} target="_blank" rel="noopener noreferrer" title={article.publisher}
          aria-label={article.title + ' — ' + article.publisher}>
          <img className="publisher-icon" width="18" height="18" alt="" loading="lazy" referrerPolicy="no-referrer"
            src={'https://www.google.com/s2/favicons?sz=64&domain=' + encodeURIComponent(new URL(article.url).hostname)}
            onError={event => { event.currentTarget.hidden = true }} />
          <span>{article.title}</span>
        </a>
        <ReadingDescription article={article} /></li>)}</ul></article></WikiWorkspace> }
}

const movies = library.watched
export const movieCount = movies.length
const movieCaption = movie => movie.year ? movie.title + ' (' + movie.year + ')' : movie.title
function moviePage(movie, heading) {
  return { artDetail: true, id: 'credits-' + movie.id, label: movie.title, heading, className: 'credits', content: <Movie movie={movie} heading={heading} /> }
}

function MovieCard({ item: movie, heading, style }) {
  const open = useOpenPage()
  const page = moviePage(movie, heading)
  return <CoverCard sharedPoster pageId={page.id} label={movieCaption(movie)} title={movie.title} src={movie.poster}
    style={style} onClick={e => open(page, e.currentTarget)} />
}

export const moviesPage = { id: 'movies', label: 'Movies', content: <Movies /> }

function Movies() {
  return <CoverGallery items={movies} Card={MovieCard} />
}

function groupPeople(credits, roleKey) {
  const people = new Map()
  for (const credit of credits) {
    if (!people.has(credit.id)) people.set(credit.id, { ...credit, roles: new Set() })
    if (credit[roleKey]) people.get(credit.id).roles.add(credit[roleKey])
  }
  return [...people.values()]
}

function People({ people, movie, empty }) {
  const open = useOpenPage()
  return <ul className="people-grid">{people.length ? people.map(person => {
    const others = otherFilms(person.id, movie)
    const photo = person.profile_path && 'https://image.tmdb.org/t/p/w185' + person.profile_path
    const personKey = 'person-' + person.id
    const content = <><PersonPortrait name={person.name} src={photo} zoomId={personKey} />{person.roles.size > 0 && <small>{[...person.roles].join(', ')}</small>}</>
    return <li key={person.id}>{others.length ? <button className="person-link" aria-label={'Watched movies with ' + person.name}
      onClick={e => open(personPage(person.id, person.name, photo, movie, others), e.currentTarget)}>{content}</button> : content}</li>
  }) : <li>{empty}</li>}</ul>
}

function otherFilms(personId, movie) {
  const ids = filmsByPerson[personId] || []
  return movies.filter(other => other.id !== movie.id && ids.includes(String(other.id)))
}

function personPage(id, name, photo, movie, others = otherFilms(id, movie)) {
  return { bubbleDive: true, id: 'person-' + id + '-from-' + movie.id, zoomId: 'person-' + id, label: name, photo,
    content: <><SphereHeading zoomId={'person-' + id} src={photo}>{name}</SphereHeading><div className="media-grid">{[movie, ...others].map(film =>
      <MovieCard item={film} heading={name} key={film.id} />)}</div></> }
}

function creditsPage(movie, label) {
  return { bubbleDive: true, id: 'credits-' + movie.id + '/' + label, label, zoomId: label,
    content: <MovieCredits movie={movie} director={label === 'Director'} /> }
}

export function restoreMoviePage(saved) {
  const credit = /^credits-(\d+)(?:\/(Cast|Director|Reading))?$/.exec(saved.id)
  const person = /^person-(\d+)-from-(\d+)$/.exec(saved.id)
  const wiki = /^wikipedia-(\d+)(?:-section-(\d+))?$/.exec(saved.id)
  const movieId = credit?.[1] || person?.[2] || wiki?.[1]
  if (!movieId) return
  const movie = movies.find(item => String(item.id) === movieId)
  if (!movie) return
  if (credit?.[2] === 'Reading') return publicationsFor(movie).size ? readingPage(movie) : undefined
  if (credit) return credit[2] ? creditsPage(movie, credit[2]) : moviePage(movie, saved.heading)
  if (person) return personPage(person[1], saved.label, saved.photo, movie)
  if (wikipedia[movie.id]) return wikiPage(movie, wikipedia[movie.id], wiki[2], saved.label)
}

const creditRequests = new Map()

function loadCredits(id) {
  if (!creditRequests.has(id)) {
    const request = fetch('./api/credits/' + id + '?v=3').then(response => {
      if (!response.ok) throw new Error('Credits unavailable')
      return response.json()
    }).catch(error => {
      creditRequests.delete(id)
      throw error
    })
    creditRequests.set(id, request)
  }
  return creditRequests.get(id)
}

function MovieCredits({ movie, director = false }) {
  const credits = useResource(loadCredits, movie.id)
  if (!credits.data) return <Status resource={credits} loading="Loading credits…" error="Couldn’t load the credits." />
  const people = director ? groupPeople(directors(credits.data.crew), 'job') : groupPeople(credits.data.cast, 'character')
  return <People people={people} movie={movie}
    empty={director ? 'No director listed.' : 'No cast listed.'} />
}

function Movie({ movie, heading }) {
  useEffect(() => {
    // Cast and Director use the same response. An open panel handles retries.
    loadCredits(movie.id).catch(() => {})
  }, [movie.id])
  const ids = [...new Set(soundtrackIndex.films[movie.id]?.soundtracks.map(match => match.releaseGroupId))].filter(id => soundtrackIndex.albums[id])
  return <DetailScene poster title={movieCaption(movie)} art={movie.poster} context={heading}>
    {['Cast', 'Director'].map(label => <DetailBubble key={label} label={label} page={creditsPage(movie, label)} />)}
    {wikipedia[movie.id] && <WikipediaBubble movie={movie} url={wikipedia[movie.id]} />}
    {publicationsFor(movie).size > 0 && <DetailBubble label="Reading" page={readingPage(movie)} />}
    {ids.map(id => <DetailBubble key={id} label="Soundtrack" preview={ids.length > 1 ? soundtrackIndex.albums[id].title : undefined}
      page={soundtrackPage(id)} />)}
  </DetailScene>
}
