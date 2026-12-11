import { DetailBubble, DetailScene } from './detail.jsx'
import { CoverCard, CoverGallery, PosterWall } from './cover-gallery.jsx'
import { useOpenPage } from './ui.jsx'
const files = import.meta.glob('./data/books.json', { eager: true, import: 'default' })
const books = files['./data/books.json']?.books || []
export const bookCount = books.length

function bookTitle(book) {
  return book.bookbrainz?.edition?.defaultAlias?.name || book.openlibrary?.edition?.title || book.title
}

function bookAuthors(book) {
  return book.bookbrainz?.edition?.authorCredit?.names?.map(a => a.name).join(', ')
    || book.openlibrary?.edition?.authors?.map(a => a.name).join(', ') || book.authors.map(a => a.name).join(', ')
}

function bookPage(book) {
  return { artDetail: true, id: 'book-' + book.id, label: bookTitle(book), content: <Book book={book} /> }
}

export function restoreBookPage({ id }) {
  const book = books.find(item => 'book-' + item.id === id)
  return book && bookPage(book)
}

function BookCard({ item: book, style }) {
  const open = useOpenPage()
  const title = bookTitle(book)
  return <CoverCard src={book.cover?.startsWith('https://') ? book.cover : null} title={title}
    label={[title, bookAuthors(book)].filter(Boolean).join(' — ')} style={style}
    onClick={e => open(bookPage(book), e.currentTarget)} />
}

export function Books() {
  return books.length ? <CoverGallery items={books} aspect={2 / 3}><PosterWall items={books} Card={BookCard} /></CoverGallery>
    : <p className="gallery-empty">No books imported yet.</p>
}

function Book({ book }) {
  const edition = book.bookbrainz?.edition
  const fallback = !edition && book.openlibrary?.edition
  const pages = edition?.pages || fallback?.pages
  const description = fallback?.description || book.description
  const details = [edition?.editionFormat || fallback?.format, pages && pages + ' pages',
    edition?.publishers?.map(p => p.name).join(', ') || fallback?.publishers?.join(', ')].filter(Boolean).join(' · ')
  const source = edition ? 'Book information: BookBrainz. Cover, description and reading history: Hardcover.'
    : fallback ? 'Book information: Open Library. Cover and reading history: Hardcover.' + (fallback.description ? '' : ' Description: Hardcover.')
    : 'Book information and reading history: Hardcover.'
  const lookup = book.bookbrainz?.status === 'unavailable' || book.openlibrary?.status === 'unavailable'
    ? 'Book information lookup unavailable.' : book.bookbrainz?.status === 'no-isbn'
    ? 'No ISBN available to match book information.' : 'No unique ISBN match in BookBrainz or Open Library.'
  const authors = bookAuthors(book)
  return <DetailScene title={bookTitle(book)} art={book.cover?.startsWith('https://') ? book.cover : null}>
    {authors && <DetailBubble label="Author" preview={authors}><p>{authors}</p></DetailBubble>}
    {description && <DetailBubble label="Description"><p>{description}</p></DetailBubble>}
    <DetailBubble label="Edition" preview={pages ? pages + ' pages' : undefined}>
      {details && <p>{details}</p>}{!edition && !fallback && <p>{lookup}</p>}
      {edition ? <a href={'https://bookbrainz.org/edition/' + edition.bbid} target="_blank" rel="noopener noreferrer">BookBrainz</a>
        : fallback && <a href={'https://openlibrary.org' + fallback.id} target="_blank" rel="noopener noreferrer">Open Library</a>}
      <p className="wiki-source">{source}</p>
    </DetailBubble>
    <DetailBubble label="Reading" preview={book.status}><p>{book.status}{book.finished && ' · ' + book.finished}</p>
      {book.rating != null && <p>Your rating: {book.rating} / 5</p>}</DetailBubble>
    {book.slug && <DetailBubble label="Hardcover" href={'https://hardcover.app/books/' + encodeURIComponent(book.slug)} />}
  </DetailScene>
}
