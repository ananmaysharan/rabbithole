import { useEffect, useRef } from 'react'
import { bookCount } from './books.jsx'
import { movieCount } from './movies.jsx'
import { listenBrainzUser } from './music.jsx'
import { SphereFace } from './sphere-face.jsx'
import './settings.css'

const groups = [
  { name: 'Movies', services: [{ name: 'Letterboxd', logo: 'letterboxd.svg', connected: movieCount > 0 }] },
  { name: 'Music', services: [
    { name: 'Spotify', logo: 'spotify.png' }, { name: 'ListenBrainz', logo: 'listenbrainz.svg', connected: Boolean(listenBrainzUser), account: listenBrainzUser },
  ] },
  { name: 'Books', services: [
    { name: 'Goodreads', logo: 'goodreads.svg' }, { name: 'Hardcover', logo: 'hardcover.png', connected: bookCount > 0 }, { name: 'The StoryGraph', logo: 'storygraph.png' },
  ] },
]

function ServiceGroup({ services, connected }) {
  if (!services.length) return null
  return <ul className="service-grid" aria-label={connected ? 'Connected services' : 'Unconnected services'}>
    {services.map(({ name, logo, account }) => <li className="service-item" key={name}>
      <span className="service-orb" aria-hidden="true">
        <SphereFace />
        <img src={'/service-logos/' + logo} alt="" />
      </span>
      <span className="service-name">{name}</span>
      <span className="service-status">
        {account || (connected ? 'Connected' : 'Not connected')}
      </span>
    </li>)}
  </ul>
}

export function Settings() {
  const title = useRef(null)
  useEffect(() => { title.current.focus({ preventScroll: true }) }, [])

  return <section className="source-settings" aria-label="Settings" ref={title} tabIndex={-1}>
    {groups.map(group => <section key={group.name} aria-label={group.name}>
      <h2>{group.name}</h2>
      <div className="service-groups">
        <ServiceGroup services={group.services.filter(service => service.connected)} connected />
        <ServiceGroup services={group.services.filter(service => !service.connected)} />
      </div>
    </section>)}
  </section>
}
