import { useLayoutEffect, useRef, useState } from 'react'
import './search-bar.css'

function SearchIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65">
    <circle cx="8.3" cy="8.3" r="5.5" />
    <path d="m12.4 12.4 4.7 4.7" strokeLinecap="round" />
  </svg>
}

export function SearchBar() {
  const [collapsed, setCollapsed] = useState(true)
  const [query, setQuery] = useState('')
  const bar = useRef(null)
  const tray = useRef(null)
  const input = useRef(null)
  const expandButton = useRef(null)
  const restoreFocus = useRef(false)

  useLayoutEffect(() => {
    if (collapsed) {
      if (restoreFocus.current) expandButton.current?.focus({ preventScroll: true })
      restoreFocus.current = false
      return
    }
    input.current.focus({ preventScroll: true })
    const node = bar.current
    const viewport = window.visualViewport
    function reposition() {
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      node.style.setProperty('--keyboard-inset', inset + 'px')
    }
    function outside(event) {
      if (!tray.current.contains(event.target)) setCollapsed(true)
    }
    if (viewport) {
      reposition()
      viewport.addEventListener('resize', reposition)
      viewport.addEventListener('scroll', reposition)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => {
      viewport?.removeEventListener('resize', reposition)
      viewport?.removeEventListener('scroll', reposition)
      document.removeEventListener('pointerdown', outside, true)
      node.style.removeProperty('--keyboard-inset')
    }
  }, [collapsed])

  return <div role="search" className="search-bar" ref={bar} data-collapsed={collapsed}>
    <div className="search-anchor">
      <div className="search-tray" ref={tray} onClick={() => { if (!collapsed) input.current.focus() }}>
        <div className="search-content" id="search-content" inert={collapsed} aria-hidden={collapsed || undefined}>
          <input ref={input} id="orb-query" type="search" aria-label="Topic to explore"
            value={query} onChange={event => setQuery(event.target.value)}
            onBlur={() => setCollapsed(true)}
            onKeyDown={event => {
              if (event.key !== 'Escape') return
              event.preventDefault()
              event.stopPropagation()
              restoreFocus.current = true
              setCollapsed(true)
            }} />
          {!query && <span className="search-hint" aria-hidden="true"><SearchIcon />Search</span>}
        </div>
        <span className="search-selected" aria-hidden="true"><SearchIcon /></span>
        {collapsed && <button type="button" className="search-expand" ref={expandButton}
          aria-label="Open search" aria-controls="search-content" aria-expanded={false}
          onClick={() => setCollapsed(false)} />}
      </div>
    </div>
  </div>
}
