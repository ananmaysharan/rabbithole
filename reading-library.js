const files = import.meta.glob('./data/reading/*.json', { eager: true, import: 'default' })
const byFilm = new Map()

export function publicationsFor(movie) {
  if (!byFilm.has(movie.id)) {
    const articles = files['./data/reading/' + movie.id + '.json'] || []
    byFilm.set(movie.id, new Map(articles.map((article, index) => [
      new URL(article.url).href, { article, endpoint: '/api/reading/' + movie.id + '/' + index },
    ])))
  }
  return byFilm.get(movie.id)
}
