export function tracksFromRelease(release) {
  const tracks = release.media.toSorted((a, b) => a.position - b.position).flatMap(medium => {
    const entries = [...(medium.pregap ? [medium.pregap] : []), ...medium.tracks, ...(medium['data-tracks'] || [])]
    return entries.toSorted((a, b) => a.position - b.position).map(t => {
      const credits = t['artist-credit'] || t.recording?.['artist-credit'] || release['artist-credit']
      return {
        disc: medium.position,
        number: release.media.length > 1 ? medium.position + '.' + t.number : t.number,
        title: t.title || t.recording?.title, mbid: t.recording?.id, recordingTitle: t.recording?.title,
        recordingArtist: t.recording?.['artist-credit']?.map(a => a.name + (a.joinphrase || '')).join(''),
        artists: credits.map(a => ({ id: a.artist.id, name: a.name, join: a.joinphrase || '' })),
        artist: credits.map(a => a.name + (a.joinphrase || '')).join(''),
      }
    })
  })
  if (!tracks.length) throw new Error('Missing tracklist')
  return tracks
}
