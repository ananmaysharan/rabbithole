// Measure the live typeset article so inline links and emphasis share the same
// sentence boundary in the card and reader. All positions are local to the prose.
const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' })
const blockSelector = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,figcaption,pre'

function* textBlocks(body) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  let parent, nodes = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const block = node.parentElement.closest(blockSelector) || body
    if (block !== parent && nodes.length) { yield nodes; nodes = [] }
    nodes.push(node)
    parent = block
  }
  if (nodes.length) yield nodes
}

function clipAt(box, origin) {
  if (!box) return 'inset(0 0 100% 0)'
  const x = Math.ceil(box.right - origin.left)
  const top = Math.floor(box.top - origin.top)
  const bottom = Math.ceil(box.bottom - origin.top)
  return `polygon(0 0, 100% 0, 100% ${top}px, ${x}px ${top}px, ${x}px ${bottom}px, 0 ${bottom}px)`
}

export function measurePreview(body, available, viewportHeight) {
  const origin = body.getBoundingClientRect()
  if (!origin.width || origin.height <= available) return null
  const range = document.createRange()
  const words = []
  let lastSentence = 0, fittingWords = 0
  // Collect just enough of the continuation to write past the viewport.
  measure: for (const nodes of textBlocks(body)) {
    const text = nodes.map(node => node.data).join('')
    let i = 0, start = 0
    for (const sentence of sentences.segment(text)) {
      for (const word of sentence.segment.matchAll(/\S+/gu)) {
        const end = sentence.index + word.index + word[0].length
        while (end > start + nodes[i].length) start += nodes[i++].length
        range.setStart(nodes[i], end - start - 1)
        range.setEnd(nodes[i], end - start)
        const box = range.getBoundingClientRect()
        if (!box.height) continue
        // Store the text position, not a live Range: opening the reader moves
        // this prose into the dialog, and moving a node collapses live Ranges.
        words.push({ node: nodes[i], offset: end - start })
        if (box.bottom - origin.top <= available) fittingWords = words.length
        if (box.top - origin.top > viewportHeight + 48) break measure
      }
      if (words.length === fittingWords) lastSentence = fittingWords
    }
  }
  if (!words.length) return null
  const count = lastSentence || fittingWords
  // Resolve the word edge against the current line breaks as the links expand.
  function clipAfter(extraWords) {
    const word = words[count + extraWords - 1]
    if (!word) return clipAt(null)
    if (!word.node.isConnected) return 'none'
    range.setStart(word.node, word.offset - 1)
    range.setEnd(word.node, word.offset)
    return clipAt(range.getBoundingClientRect(), body.getBoundingClientRect())
  }
  return { clip: clipAfter(0), clipAfter, remaining: words.length - count }
}
