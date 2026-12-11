// Extracted bodies often repeat the article's own title, which the page already shows as its
// heading, sometimes after a photo or inside a wrapper. Look through the opening of the body
// for a heading or short block that says the same thing, and leave it out.
const words = text => text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean)
function repeatsTitle(text, title) {
  const said = words(text), wanted = words(title)
  if (!said.length || !wanted.length || said.length > wanted.length * 1.3 + 2) return false
  const have = new Set(said)
  return wanted.filter(word => have.has(word)).length >= wanted.length * .85
}
const untitled = new WeakMap()
export function withoutTitle(page, title) {
  if (!page?.nodes || !title) return page
  const known = untitled.get(page)
  if (known?.title === title) return known.page
  // Work on a copy: the page's nodes are shared by everything that renders it.
  const body = document.createElement('div')
  for (const node of page.nodes) body.append(node.cloneNode(true))
  const opening = [...body.querySelectorAll('h1, h2, h3, h4, p, header, div')].slice(0, 12)
  const repeat = opening.find(element => element.textContent.trim().length < 400 &&
    (element.matches('h1, h2, h3, h4') || !element.querySelector('h1, h2, h3, h4, p')) && repeatsTitle(element.textContent, title))
  const result = repeat ? (repeat.remove(), { ...page, nodes: [...body.childNodes] }) : page
  untitled.set(page, { title, page: result })
  return result
}
