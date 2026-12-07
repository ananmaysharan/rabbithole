// Serve the artwork already cached by index-reflections at gallery resolution.
// A checkout without that optional cache uses the original image URLs.
import { cachedThumbnailNames, thumbnailName } from './cached-cover.mjs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

// Bake the blur into a tiny texture so motion only composites existing pixels.
async function softPoster(path) {
  const image = await sharp(path).resize(24, 32, { fit: 'fill' }).blur(2).webp({ quality: 86 }).toBuffer()
  return 'data:image/webp;base64,' + image.toString('base64')
}

export function coverThumbnails() {
  const id = 'virtual:cover-thumbnails'
  let config
  return {
    name: 'cover-thumbnails',
    configResolved(value) { config = value },
    resolveId(source) { if (source === id) return '\0' + id },
    async load(source) {
      if (source !== '\0' + id) return
      const data = join(config.root, 'data')
      const directory = join(data, '.reflection-thumbnails')
      const files = await cachedThumbnailNames(directory)
      const covers = {}
      const softPosters = {}
      if (files.size) {
        for (const [file, list, field] of [
          ['letterboxd', 'watched', 'poster'], ['books', 'books', 'cover'], ['music-plays', 'plays', 'cover'],
          ['music-covers', 'albums', 'cover'],
        ]) {
          if (file === 'books' && config.mode === 'cloudflare') continue
          const path = join(data, file + '.json')
          this.addWatchFile(path)
          let records
          try { records = JSON.parse(await readFile(path, 'utf8'))[list] }
          catch (error) { if (error.code === 'ENOENT') continue; throw error }
          for (const url of new Set(Object.values(records).map(item => item[field]).filter(Boolean))) {
            if (!URL.canParse(url)) continue
            const name = thumbnailName(url)
            if (!files.has(name) || covers[url]) continue
            if (file === 'letterboxd') softPosters[url] = await softPoster(join(directory, name))
            if (config.command === 'build') {
              const asset = 'assets/covers/' + name
              this.emitFile({ type: 'asset', fileName: asset, source: await readFile(join(directory, name)) })
              covers[url] = config.base + asset
            } else covers[url] = config.base + 'data/.reflection-thumbnails/' + name
          }
        }
      }
      return 'export default ' + JSON.stringify(covers) + '; export const softenedPosters = ' + JSON.stringify(softPosters)
    },
  }
}
