import { publicationsFor } from './reading-library.js'
import { useOpenPage } from './ui.jsx'
import { PublicationText, WikiWorkspace } from './wikipedia.jsx'

function readingPage(owner, publication) {
  const { article } = publication
  const id = owner + '/article-' + encodeURIComponent(article.url)
  return { id, zoomId: id, label: article.title, bubbleDive: true,
    content: <WikiWorkspace sectionReader publications={publicationsFor(owner)}>
      <article className="wiki-reader publication-reader">
        <h2 className="grid-heading" tabIndex={-1}>{article.title}</h2>
        <PublicationText publication={publication} />
      </article>
    </WikiWorkspace> }
}

export function restoreReadingPage(id, kind) {
  if (!id.startsWith(kind + '-')) return
  const separator = id.indexOf('/article-')
  if (separator === -1) return
  const owner = id.slice(0, separator)
  const publication = publicationsFor(owner).get(decodeURIComponent(id.slice(separator + 9)))
  return publication && readingPage(owner, publication)
}

export function ReadingBubbles({ owner }) {
  const open = useOpenPage()
  const publications = publicationsFor(owner)
  if (!publications.size) return null
  return <section className="reading-bubbles" aria-label="Further reading">
    {[...publications.values()].map(publication => {
      const { article } = publication
      const page = readingPage(owner, publication)
      return <button key={article.url} className="article-bubble" data-page-id={page.id}
        onClick={event => open(page, event.currentTarget)}>
        <span className="article-pearl" data-zoom-id={page.id}>{article.publisher}</span>
        <span className="article-title">{article.title}</span>
      </button>
    })}
  </section>
}
