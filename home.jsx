import { useLayoutEffect, useRef } from 'react'
import { drawBubbleMap } from './bubble-map.js'
import { useOpenPage } from './ui.jsx'
import { moviesPage } from './movies.jsx'
import { Music } from './music.jsx'

export const categories = [
  moviesPage,
  { id: 'music', label: 'Music', content: <Music /> },
  // Books is hidden for now; its pages (books.jsx) are kept for when it comes back.
]

export function Home({ passage, finishEntry, finishBack }) {
  const open = useOpenPage()
  const stage = useRef(null)
  const map = useRef(null)
  useLayoutEffect(() => {
    const buttons = [...stage.current.querySelectorAll('.category')]
    map.current = drawBubbleMap(stage.current, buttons, button => {
      const category = categories.find(item => item.id === button.dataset.page)
      open(category, button)
    })
    return () => map.current.dispose()
  }, [open])
  useLayoutEffect(() => {
    if (!passage) { map.current.clearFlight(); return }
    map.current.travel(passage.entry.page.id, passage.returning, passage.returning ? finishBack : finishEntry)
  }, [passage, finishEntry, finishBack])
  return <>
    <canvas className="bubble-scene" aria-hidden="true" />
    <div id="categories" ref={stage}><canvas className="bubble-labels" content="drawable" layoutsubtree="">
      {categories.map(({ id, label }) =>
        <button type="button" key={id} className="category" drawable="" data-page={id} aria-label={label}>
          <span className="bubble-caption">{label}</span>
        </button>)}
    </canvas></div>
  </>
}
