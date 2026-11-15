import { openSoundtrack } from './music.js'
import index from './data/soundtracks.json'

export function renderSoundtracks(section, movieId) {
  const groups = new Set(index.films[movieId]?.soundtracks.map(match => match.releaseGroupId))
  const albumIds = [...groups].filter(id => index.albums[id])
  for (const id of albumIds) {
    const album = { ...index.albums[id], id, cover: 'https://coverartarchive.org/release-group/' + id + '/front-250' }
    const source = document.createElement('button')
    source.type = 'button'
    source.className = 'credits-module source-tile'
    source.textContent = albumIds.length === 1 ? 'Soundtrack' : album.title
    source.onclick = () => openSoundtrack(album, source)
    section.append(source)
  }
}
