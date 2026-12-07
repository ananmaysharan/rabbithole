// pico returns face centres and diameters in the coordinate space of the thumbnail.
import { pico } from './vendor/pico/pico.js'
import cascadeUrl from './vendor/pico/facefinder.bin?url'

let classifier
async function crop(bitmap) {
  classifier ??= fetch(cascadeUrl).then(async response => {
    if (!response.ok) throw new Error('Face detector unavailable')
    return pico.unpack_cascade(new Int8Array(await response.arrayBuffer()))
  }).catch(error => { classifier = null; throw error })
  const classify = await classifier
  const scale = Math.min(1, 224 / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
  ctx.drawImage(bitmap, 0, 0, width, height)
  const rgba = ctx.getImageData(0, 0, width, height).data
  const pixels = new Uint8Array(width * height)
  for (let i = 0; i < pixels.length; i++) {
    const p = i * 4
    pixels[i] = (2 * rgba[p] + 7 * rgba[p + 1] + rgba[p + 2]) / 10
  }
  const edge = Math.min(width, height)
  const detections = pico.run_cascade({ pixels, nrows: height, ncols: width, ldim: width }, classify,
    { shiftfactor: .075, scalefactor: 1.1, minsize: Math.max(20, edge * .15), maxsize: edge })
  const faces = pico.cluster_detections(detections, .2).filter(face => face[3] > 5)
  if (!faces.length) return null
  const [cy, cx, diameter] = faces.sort((a, b) => b[3] - a[3])[0]
  // Include hair and shoulders, leaving extra headroom inside the circular mask.
  const side = Math.min(edge, Math.max(edge * .5, diameter * 1.95))
  const left = Math.max(0, Math.min(width - side, cx - side / 2))
  const top = Math.max(0, Math.min(height - side, cy - side * .53))
  return { width: width / side, height: height / side, left: -left / side, top: -top / side }
}

self.onmessage = async ({ data: { src, bitmap } }) => {
  try { self.postMessage({ src, frame: await crop(bitmap) }) }
  catch { self.postMessage({ src, frame: null }) }
  finally { bitmap.close() }
}
