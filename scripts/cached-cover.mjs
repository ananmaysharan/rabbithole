import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import sharp from 'sharp'

export const thumbnailDirectory = new URL('../data/.reflection-thumbnails/', import.meta.url)
export const thumbnailName = src => createHash('sha256').update(new URL(src).href).digest('hex') + '.webp'

export async function cachedThumbnailNames(directory = thumbnailDirectory) {
  try { return new Set(await readdir(directory)) }
  catch (error) {
    if (error.code === 'ENOENT') return new Set()
    throw error
  }
}

export async function cachedCover(src) {
  const url = new URL(src)
  if (url.protocol !== 'https:') throw new Error('Missing artwork')
  const key = thumbnailName(src)
  const file = new URL(key, thumbnailDirectory)
  try { return await readFile(file) } catch (error) { if (error.code !== 'ENOENT') throw error }
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) })
  if (!response.ok) {
    await response.body?.cancel()
    throw Object.assign(new Error('Artwork HTTP ' + response.status), { status: response.status })
  }
  const image = await sharp(Buffer.from(await response.arrayBuffer())).rotate()
    .resize(320, 384, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer()
  await mkdir(thumbnailDirectory, { recursive: true })
  const temporary = new URL(key + randomUUID() + '.tmp', thumbnailDirectory)
  await writeFile(temporary, image)
  await rename(temporary, file)
  return image
}
