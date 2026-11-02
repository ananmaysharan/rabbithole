import index from './data/soundtracks.json'

export function renderSoundtracks(section, movieId) {
  const groups = new Set(index.films[movieId]?.soundtracks.map(match => match.releaseGroupId))
  const albumIds = [...groups].filter(id => index.albums[id])
  for (const id of albumIds) {
    const source = document.createElement('a')
    source.className = 'credits-module source-tile'
    source.href = 'https://musicbrainz.org/release-group/' + id
    source.target = '_blank'
    source.rel = 'noopener noreferrer'
    source.textContent = albumIds.length === 1 ? 'MusicBrainz' : index.albums[id].title + ' on MusicBrainz'
    section.append(source)
  }
}
