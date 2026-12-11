import covers, { softenedPosters } from 'virtual:cover-thumbnails'
import { ArtworkFlow } from './artwork-flow.jsx'
import './movie-backdrop.css'

export function MovieBackdrop({ poster, active, speed }) {
  const soft = softenedPosters[poster]
  const src = covers[poster] || poster
  return <div aria-hidden="true" className="detail-background movie-backdrop"
    data-baked={soft ? '' : undefined} style={{ '--poster-image': 'url(' + JSON.stringify(soft || src) + ')' }}>
    <div className="movie-backdrop-base" />
    {active && <ArtworkFlow src={src} speed={speed} />}
  </div>
}
