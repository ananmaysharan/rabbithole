import { useState } from 'react'
import { openSite, SitePopup } from './site-popup.jsx'
import { StarHalfIcon, StarIcon } from '@phosphor-icons/react'
import { MovieBackdrop } from './movie-backdrop.jsx'
import { PortraitPhoto } from './portrait-photo.jsx'
import { DetailScene } from './detail.jsx'
import { PersonPortrait } from './sphere-face.jsx'
import { Status, useOpenPage, useResource } from './ui.jsx'
import { CoverGallery, CoverCard, PosterWall } from './cover-gallery.jsx'
import { directors, lastWatchDate } from './credits.js'
import { WikipediaMark, wikiPage } from './wikipedia.jsx'
import library from './data/letterboxd.json'
import releaseDates from './data/movie-release-dates.json'
import overviews from './data/movie-overviews.json'
import filmsByPerson from './data/watched-people.json'
import wikipedia from './data/wikipedia.json'

import { ReadingDeck } from './feed.jsx'

const movies = library.watched
export const movieCount = movies.length
const movieCaption = movie => movie.year ? movie.title + ' (' + movie.year + ')' : movie.title
function moviePage(movie, heading) {
  return { artDetail: true, id: 'credits-' + movie.id, label: movie.title, heading, className: 'credits', content: <Movie movie={movie} heading={heading} /> }
}

function MovieCard({ item: movie, heading, style }) {
  const open = useOpenPage()
  const page = moviePage(movie, heading)
  return <CoverCard sharedPoster tilt={false} pageId={page.id} label={movieCaption(movie)} title={movie.title} src={movie.poster}
    style={style} onClick={e => open(page, e.currentTarget)} />
}

export const moviesPage = { id: 'movies', label: 'Movies', content: <Movies /> }

function Movies() {
  return <CoverGallery items={movies} aspect={2 / 3}><PosterWall items={movies} Card={MovieCard} /></CoverGallery>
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
    // Everyone is clickable: their page shows this film and any others you've watched with them.
    return <li key={person.id}><button className="person-link" aria-label={person.name + (others.length ? ', and other films you watched with them' : '')}
      onClick={e => open(personPage(person.id, person.name, photo, movie, others), e.currentTarget)}>{content}</button></li>
  }) : <li>{empty}</li>}</ul>
}

function otherFilms(personId, movie) {
  const ids = filmsByPerson[personId] || []
  return movies.filter(other => other.id !== movie.id && ids.includes(String(other.id)))
}

// A person's films from TMDB, newest first; [] when they can't be loaded.
const loadPersonFilms = id => fetch('/api/person/' + id).then(response => response.ok ? response.json() : [])

// A person page sits on the film's own backdrop: a small photo with the name beside it, the
// films you've watched with them, then the rest of their films as "Recommended for you".
function Person({ id, name, photo, movie, watched }) {
  const films = useResource(loadPersonFilms, id)
  const seen = new Set(watched.map(film => String(film.id)))
  const recommended = (films.data || []).filter(film => !seen.has(String(film.id)))
  return <div className="person-page">
    <MovieBackdrop poster={movie.poster} active />
    <h2 className="grid-heading person-heading" tabIndex={-1} data-zoom-id={'person-' + id}>
      <PortraitPhoto src={photo} fallback={name[0]} />
      <span>{name}</span>
    </h2>
    <section className="person-row" aria-label="Watched">
      <h3>Watched</h3>
      <div className="person-films">{watched.map(film => <MovieCard item={film} heading={name} key={film.id} />)}</div>
    </section>
    {recommended.length > 0 && <section className="person-row" aria-label="Recommended for you">
      <h3>Recommended for you</h3>
      <div className="person-films">{recommended.map(film => <figure className="person-film" key={film.id}>
        <img src={'https://image.tmdb.org/t/p/w342' + film.poster} alt={film.title + ' poster'} loading="lazy" />
        <figcaption>{film.title}<small>{film.released.slice(0, 4)}</small></figcaption>
      </figure>)}</div>
    </section>}
  </div>
}

function personPage(id, name, photo, movie, others = otherFilms(id, movie)) {
  // Watched films, most recently watched first.
  const watched = [movie, ...others].sort((a, b) => (lastWatchDate(b) || '').localeCompare(lastWatchDate(a) || ''))
  return { bubbleDive: true, insetDive: true, id: 'person-' + id + '-from-' + movie.id, zoomId: 'person-' + id, label: name, photo,
    content: <Person id={id} name={name} photo={photo} movie={movie} watched={watched} /> }
}

function creditsPage(movie, label) {
  return { bubbleDive: true, insetDive: true, id: 'credits-' + movie.id + '/' + label, label, zoomId: label,
    content: <MovieCredits movie={movie} director={label === 'Director'} /> }
}

export function restoreMoviePage(saved) {
  const credit = /^credits-(\d+)(?:\/(Cast|Director))?$/.exec(saved.id)
  const person = /^person-(\d+)-from-(\d+)$/.exec(saved.id)
  const wiki = /^wikipedia-(\d+)(?:-section-(\d+))?$/.exec(saved.id)
  const movieId = credit?.[1] || person?.[2] || wiki?.[1]
  if (!movieId) return
  const movie = movies.find(item => String(item.id) === movieId)
  if (!movie) return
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

const watchDateFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })

function DiaryDetails({ movie }) {
  const date = lastWatchDate(movie)
  const rating = movie.rating
  const review = (movie.diary || []).filter(entry => (entry.review || entry.reviewUrl) && (entry.reviewUrl || entry.url) && entry.rating === rating)
    .sort((a, b) => (b.watched || '').localeCompare(a.watched || ''))[0]
  const stars = rating > 0 && <span className="diary-stars" aria-label={'Rated ' + rating + ' out of 5 stars'} role="img">
    Rated {Array.from({ length: Math.floor(rating) }, (_, i) => <StarIcon key={i} weight="fill" aria-hidden="true" />)}
    {rating % 1 > 0 && <StarHalfIcon weight="fill" aria-hidden="true" />}
  </span>
  const release = releaseDates[movie.id] || movie.year
  if (!date && !rating && !release) return null
  return <div className="movie-diary">
    {review && stars ? <a href={review.reviewUrl || review.url} target="_blank" rel="noreferrer" aria-label={'Read the Letterboxd review, rated ' + rating + ' out of 5'}>{stars}</a> : stars}
    {release && <time dateTime={String(release)}>Released {releaseDates[movie.id] ? watchDateFormat.format(new Date(release + 'T00:00:00Z')) : release}</time>}
    {date && <time dateTime={date}>Watched {watchDateFormat.format(new Date(date + 'T00:00:00Z'))}</time>}
  </div>
}

function MoviePeople({ movie }) {
  const credits = useResource(loadCredits, movie.id)
  const open = useOpenPage()
  if (!credits.data) return <aside className="movie-people"><Status resource={credits} loading="Loading credits…" error="Couldn’t load the credits." /></aside>
  const crew = groupPeople(directors(credits.data.crew), 'job')
  const cast = groupPeople(credits.data.cast, 'character')
  return <aside className="movie-people" aria-label="Film credits">
    {crew.length > 0 && <section><h3>{crew.length === 1 ? 'Director' : 'Directors'}</h3>
      <People movie={movie} people={crew} /></section>}
    {cast.length > 0 && <section><h3>Cast</h3>
      <People movie={movie} people={cast.slice(0, 5)} />
      {cast.length > 5 && <button className="full-cast" data-zoom-id="Cast" onClick={e => open(creditsPage(movie, 'Cast'), e.currentTarget)}>{cast.length - 5} more</button>}
    </section>}
  </aside>
}

function Movie({ movie, heading }) {
  // Under the rating: Wikipedia, Letterboxd and the r/movies discussion thread in white, then the
  // film's reading as cards you scroll down through like the feed.
  const [site, setSite] = useState(null)
  const diaryUrl = movie.diary?.find(entry => entry.url)?.url
  const letterboxd = diaryUrl ? diaryUrl.replace(/letterboxd\.com\/[^/]+\/film\//, 'letterboxd.com/film/') : movie.url
  const reddit = 'https://www.reddit.com/r/movies/search/?restrict_sr=1&sort=relevance&q=' + encodeURIComponent('"Official Discussion" ' + movie.title)
  const metadata = <>
    <DiaryDetails movie={movie} />
    <div className="film-links">
      {wikipedia[movie.id] && <WikipediaMark movie={movie} url={wikipedia[movie.id]} />}
      {letterboxd && <button type="button" className="film-link" aria-label="Letterboxd" title="Letterboxd" onClick={() => openSite(letterboxd, setSite)}>
        <img src="/icons/letterboxd.svg" alt="" width="22" height="22" /></button>}
      <button type="button" className="film-link" aria-label="r/movies discussion" title="r/movies official discussion" onClick={() => openSite(reddit, setSite)}>
        <img src="/icons/reddit.svg" alt="" width="22" height="22" /></button>
    </div>
    {site && <SitePopup href={site} onClose={() => setSite(null)} />}
    <ReadingDeck movie={movie} owner={'credits-' + movie.id} />
  </>
  return <DetailScene coverLayout title={movie.title} overview={overviews[movie.id]} art={movie.poster} context={heading} metadata={metadata}
    asideContent={<MoviePeople movie={movie} />} />
}
