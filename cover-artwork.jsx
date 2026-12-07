import { useState } from 'react'
import thumbnails from 'virtual:cover-thumbnails'
import { Artwork } from './ui.jsx'

// Keep the edition and image ID selected by the album importer.
const archiveThumbnail = /^(https:\/\/coverartarchive\.org\/(?:release|release-group)\/[0-9a-f-]+\/(?:front|\d+))-(?:250|500|1200)$/i
export const isArchiveCover = src => archiveThumbnail.test(src)

function ArchiveArtwork({ src, preview, base }) {
  const [stage, setStage] = useState('preview')
  if (stage === 'fallback') return <Artwork src={preview} fallback={src} />
  const medium = base + '-500'
  const large = base + '-1200'
  const candidates = [preview + ' 250w', medium + ' 500w']
  if (stage === 'responsive') candidates.push(large + ' 1200w')

  // Paint the cached image first. Native selection tracks both display density
  // and the new slot width when this same image moves into album detail.
  return <img alt="" draggable={false} loading="lazy" decoding="async" src={preview}
    sizes="auto, (max-width: 600px) 60vw, 260px"
    srcSet={stage === 'preview' ? undefined : candidates.join(', ')}
    onLoad={stage === 'preview' ? () => setStage('responsive') : undefined}
    onError={event => setStage(stage === 'responsive' && event.currentTarget.currentSrc === large ? 'medium' : 'fallback')} />
}

export function CoverArtwork({ src }) {
  const preview = thumbnails[src] || src
  const match = archiveThumbnail.exec(src)
  return match ? <ArchiveArtwork key={src} src={src} preview={preview} base={match[1]} />
    : <Artwork src={preview} fallback={src} />
}
