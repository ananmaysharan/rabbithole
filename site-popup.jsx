import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

// A real web page in a floating window over whatever you're looking at, like Little Arc:
// nearly full screen, behind the tabs, with its own X. In the desktop app it shares the
// reader's sign-ins; in a browser the page opens in a new tab instead.
const desktop = globalThis.rabbithole

// An X drawn with the same stroke as the app's back chevron.
export const CloseGlyph = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false"><path d="M4.25 4.25l7.5 7.5M11.75 4.25l-7.5 7.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>

export function openSite(href, setOpen) {
  if (desktop) setOpen(href)
  else window.open(href, '_blank', 'noopener')
}

// The real page in a small floating window, like Little Arc: rounded, shadowed, with a slim
// bar showing where you are. It shares the reader's cookies, so sign-ins carry over.
export function MiniWindow({ href, load = true, ref }) {
  const view = useRef(null)
  const [address, setAddress] = useState(() => URL.parse(href)?.hostname.replace(/^www\./, '') || href)
  useEffect(() => {
    const node = view.current
    const follow = event => setAddress(URL.parse(event.url)?.hostname.replace(/^www\./, '') || event.url)
    node?.addEventListener('did-navigate', follow)
    return () => node?.removeEventListener('did-navigate', follow)
  }, [load])
  return <div className="mini-window" ref={ref}>
    <div className="mini-window-bar">{address}</div>
    {/* The page itself loads once the window has landed, so it can't stall the animation. */}
    {load ? <webview ref={view} src={href} partition="persist:reader" /> : <div className="mini-window-blank" />}
  </div>
}

export function SitePopup({ href, onClose }) {
  const frame = useRef(null)
  const [landed, setLanded] = useState(false)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setLanded(true); return }
    // Only the empty frame moves; the page loads after it has landed.
    frame.current.animate([{ transform: 'scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 300, easing: 'cubic-bezier(.2,.9,.25,1)' }).finished.then(() => setLanded(true), () => {})
  }, [])
  useEffect(() => {
    const close = event => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [onClose])
  return createPortal(<div className="site-popup" onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <button type="button" className="glass-button linked-close" onClick={onClose} aria-label="Close"><CloseGlyph /></button>
    <MiniWindow href={href} load={landed} ref={frame} />
  </div>, document.body)
}
