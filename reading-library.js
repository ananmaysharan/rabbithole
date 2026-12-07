import albumReviews from './data/album-reviews.json'

const files = import.meta.glob('./data/reading/*.json', { eager: true, import: 'default' })
const byOwner = new Map()

export function publicationsFor(owner) {
  const key = owner.replace(/^credits-/, '')
  if (!byOwner.has(key)) {
    const curated = files['./data/reading/' + key + '.json']
    const reviews = key.startsWith('album-') && albumReviews[key.slice(6)]?.articles
    const articles = curated?.length ? curated : reviews || []
    byOwner.set(key, new Map(articles.map((article, index) => [
      new URL(article.url).href, { article, endpoint: '/api/reading/' + key + '/' + index },
    ])))
  }
  return byOwner.get(key)
}
