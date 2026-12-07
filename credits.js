export function directors(crew) {
  return crew.filter(({ job }) => job === 'Director' || job === 'Co-Director')
}

export function lastWatchDate(movie) {
  return (movie.diary || []).reduce((latest, entry) =>
    entry.watched > latest ? entry.watched : latest, '')
}
