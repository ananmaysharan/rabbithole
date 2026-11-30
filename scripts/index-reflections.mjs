import sharp from 'sharp'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { buildLibrary } from '../music-library.js'

const data = new URL('../data/', import.meta.url)
const cache = new URL('.reflection-thumbnails/', data)
await mkdir(cache, { recursive: true })
async function read(name) {
  return JSON.parse(await readFile(new URL(name + '.json', data)))
}

async function titles(category) {
  if (category === 'movies') return (await read('letterboxd')).watched.map(m => ({ title: m.title, cover: m.poster }))
  if (category === 'books') return (await read('books')).books
  if (category === 'music') {
    const { plays } = await read('music-plays')
    return [...buildLibrary(plays, await read('music-catalog'), new Map()).albums.values()]
  }
  throw new Error('Expected movies, music or books')
}

async function thumbnail(item, width, height) {
  try {
    const url = new URL(item.cover)
    if (url.protocol !== 'https:') throw new Error('Missing artwork')
    const key = createHash('sha256').update(url.href).digest('hex')
    const file = new URL(key + '.webp', cache)
    let image
    try { image = await readFile(file) } catch (error) {
      if (error.code !== 'ENOENT') throw error
      const response = await fetch(url, { signal: AbortSignal.timeout(12000) })
      if (!response.ok) throw new Error(String(response.status))
      image = await sharp(Buffer.from(await response.arrayBuffer())).rotate()
        .resize(320, 384, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer()
      const temporary = new URL(key + randomUUID() + '.tmp', cache)
      await writeFile(temporary, image)
      await rename(temporary, file)
    }
    return { image: await sharp(image).resize(width, height, { fit: 'contain', background: '#eee' })
      .flatten({ background: '#eee' }).grayscale().png().toBuffer(), hasCover: true }
  } catch {
    const title = String(item.title).replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch])
    const card = '<svg width="240" height="300" xmlns="http://www.w3.org/2000/svg"><rect width="240" height="300" fill="#d3d3d3"/><text x="120" y="152" text-anchor="middle" font-family="sans-serif" font-size="19" textLength="205" lengthAdjust="spacingAndGlyphs">' + title + '</text></svg>'
    return { image: await sharp(Buffer.from(card)).resize(width, height, { fit: 'fill' }).png().toBuffer(), hasCover: false }
  }
}

// Divide latitude into equal bands. Allocate cells by circumference so the
// smaller polar rings have fewer covers, with roughly even surface spacing.
function surfaceCells(count) {
  const rows = Math.max(1, Math.round(Math.sqrt(count * Math.PI / 4)))
  const cells = []
  for (let row = 0; row < rows; row++) {
    const top = Math.PI * row / rows
    const bottom = Math.PI * (row + 1) / rows
    const end = Math.round(count * (1 - Math.cos(bottom)) / 2)
    const columns = end - cells.length
    const latitudeScale = Math.sin((top + bottom) / 2)
    for (let col = 0; col < columns; col++) {
      cells.push({
        u: (col + (row % 2 ? 0.68 : 0.32)) / columns,
        v: (row + 0.5) / rows,
        arcWidth: 2 * Math.PI * latitudeScale / columns,
        arcHeight: bottom - top,
        latitudeScale,
      })
    }
  }
  return cells
}

async function makeGrid(category) {
  const output = new URL(category + '-grid.webp', data)
  let items
  try { items = await titles(category) } catch (error) {
    if (error.code !== 'ENOENT' || category === 'movies') throw error
    await rm(output, { force: true })
    return
  }
  if (!items.length) {
    await rm(output, { force: true })
    return
  }
  const portrait = category !== 'music'
  const atlasWidth = 3072, atlasHeight = atlasWidth / 2
  const pixelsPerRadian = atlasHeight / Math.PI
  const slots = surfaceCells(items.length)
  const posters = new Array(items.length)
  let next = 0, available = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      const slot = slots[i]
      const aspect = portrait ? 2 / 3 : 1
      const arc = portrait ? Math.min(slot.arcHeight * 0.71, slot.arcWidth * 0.56 / aspect, 0.80)
        : Math.min(slot.arcHeight * 0.52, slot.arcWidth * 0.48)
      const height = Math.max(1, Math.round(pixelsPerRadian * arc))
      const width = Math.max(1, Math.round(height * aspect))
      const { image, hasCover } = await thumbnail(items[i], width, height)
      if (hasCover) available++
      const atlasCoverWidth = Math.max(1, Math.round(width / slot.latitudeScale))
      posters[i] = {
        input: await sharp(image).resize(atlasCoverWidth, height, { fit: 'fill' }).png().toBuffer(),
        left: Math.round(slot.u * atlasWidth - atlasCoverWidth / 2),
        top: Math.round(slot.v * atlasHeight - height / 2),
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  const temporary = new URL(category + '-grid-' + process.pid + '.webp', data)
  await sharp({ create: { width: atlasWidth, height: atlasHeight, channels: 3, background: '#fff' } })
    .composite(posters).webp({ quality: 86 }).toFile(fileURLToPath(temporary))
  await rename(temporary, output)
  console.log(category, items.length, 'titles,', available, 'covers,', items.length - available, 'title cards')
}

for (const category of process.argv.slice(2)) await makeGrid(category)
