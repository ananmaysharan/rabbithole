import { createContext, useContext, useEffect, useState } from 'react'

export const DetailNavigation = createContext(null)
export const Navigation = createContext(null)
export const useOpenPage = () => useContext(Navigation)

export function Artwork({ src, alt = '', lazy = true, fallback, ...props }) {
  const [failure, setFailure] = useState(null)
  const retry = failure?.src === src
  const url = retry ? fallback : src
  if (!url || (retry && (failure.exhausted || url === src))) return null
  return <img {...props} alt={alt} src={url} loading={lazy ? 'lazy' : undefined}
    draggable={false} onError={() => setFailure({ src, exhausted: retry })} />
}

export function Heading({ children }) {
  return <h2 className="grid-heading" tabIndex={-1}>{children}</h2>
}

// Keep loading, retry and cancellation consistent across the three remote readers.
export function useResource(load, key) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    load(key, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ key, attempt, data })
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, attempt, error: true })
    })
    return () => controller.abort()
  }, [load, key, attempt])
  return { ...(result?.key === key && result.attempt === attempt ? result : {}), retry: () => setAttempt(a => a + 1) }
}

export function Status({ resource, loading, error }) {
  return <p role="status">{resource.error ? <>{error} <button onClick={resource.retry}>Try again</button></> : loading}</p>
}
