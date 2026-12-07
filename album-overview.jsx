import { useId, useLayoutEffect, useRef, useState } from 'react'

// Keep the opening sentences beside the sleeve. Fit a word-level excerpt only
// when even the first sentence would push the next row below the artwork.
export function AlbumOverview({ text }) {
  const host = useRef(null)
  const measure = useRef(null)
  const id = useId()
  const [preview, setPreview] = useState(text)
  const [expanded, setExpanded] = useState(false)
  useLayoutEffect(() => {
    const block = host.current
    const intro = block.closest('.cover-intro')
    const copy = intro.querySelector('.cover-copy')
    const art = intro.closest('.cover-detail').querySelector('.detail-art')
    const probe = measure.current
    const sentences = Array.from(new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text), s => s.segment.trim())
    function fit() {
      if (!intro.clientWidth) return
      delete block.dataset.below
      const line = parseFloat(getComputedStyle(probe).lineHeight)
      const available = art.offsetHeight - (block.offsetTop - copy.offsetTop)
      const below = matchMedia('(max-width: 540px)').matches || available < line * 2
      if (below) block.dataset.below = ''
      const limit = below ? line * 3 : available
      const [words, more] = probe.children
      words.textContent = text
      more.hidden = true
      if (probe.offsetHeight <= limit + .5) { setPreview(text); return }
      more.hidden = false
      function longest(parts, suffix) {
        let lo = 0, hi = parts.length
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2)
          words.textContent = parts.slice(0, mid).join(' ') + suffix
          if (probe.offsetHeight <= limit + .5) lo = mid
          else hi = mid - 1
        }
        return lo ? parts.slice(0, lo).join(' ') + suffix : ''
      }
      setPreview(longest(sentences, '') || longest(text.split(/\s+/), '…'))
    }
    fit()
    const observer = new ResizeObserver(fit)
    for (const element of [intro, copy, art]) observer.observe(element)
    return () => observer.disconnect()
  }, [text])
  return <div className="album-overview" ref={host}>
    <p><span id={id}>{expanded ? text : preview}</span>{preview !== text && <>{' '}
      <button type="button" aria-controls={id} aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}>{expanded ? 'Less' : 'More'}</button></>}</p>
    <p ref={measure} aria-hidden="true" className="overview-measure"><span /><span> More</span></p>
  </div>
}
