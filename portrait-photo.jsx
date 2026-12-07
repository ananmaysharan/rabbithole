import { useState } from 'react'

const frames = new Map()
const pending = new Map()
let worker
function locateFace(image) {
  const src = image.currentSrc
  if (frames.has(src)) return frames.get(src)
  if (!worker) {
    worker = new Worker(new URL('./portrait-crop.worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      pending.get(data.src)?.(data.frame)
      pending.delete(data.src)
    }
    worker.onerror = () => {
      for (const finish of pending.values()) finish(null)
      pending.clear()
      worker.terminate()
      worker = null
    }
  }
  const result = new Promise(resolve => {
    pending.set(src, resolve)
    createImageBitmap(image).then(bitmap => {
      try { worker.postMessage({ src, bitmap }, [bitmap]) }
      catch { bitmap.close(); pending.delete(src); resolve(null) }
    }, () => { pending.delete(src); resolve(null) })
  })
  frames.set(src, result)
  return result
}

export function PortraitPhoto({ src, fallback }) {
  const [frame, setFrame] = useState(null)
  const [loadMode, setLoadMode] = useState('cors')
  const style = frame && Object.fromEntries(Object.entries(frame).map(([key, value]) => [key, value * 100 + '%']))
  return <span className="portrait-surface" aria-hidden="true">
    <span className="portrait-initials">{fallback}</span>
    {src && loadMode !== 'failed' && <img key={loadMode} crossOrigin={loadMode === 'cors' ? 'anonymous' : undefined} src={src} alt="" loading="lazy" draggable="false" style={style || undefined}
      onError={() => setLoadMode(loadMode === 'cors' ? 'display' : 'failed')} onLoad={async event => {
        try { if (loadMode === 'cors') setFrame(await locateFace(event.currentTarget)) } catch { /* Use the top-biased crop. */ }
      }} />}
  </span>
}
