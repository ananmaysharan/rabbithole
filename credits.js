export function directors(crew) {
  return crew.filter(({ job }) => job === 'Director' || job === 'Co-Director')
}
