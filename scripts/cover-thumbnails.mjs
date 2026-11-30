// Serve the artwork already cached by index-reflections at gallery resolution.
// A checkout without that optional cache uses the original image URLs.
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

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
      const files = new Set(await readdir(directory).catch(error => {
        if (error.code === 'ENOENT') return []
        throw error
      }))
      const covers = {}
      if (files.size) {
        for (const [file, list, field] of [
          ['letterboxd', 'watched', 'poster'], ['books', 'books', 'cover'], ['music-plays', 'plays', 'cover'],
        ]) {
          const path = join(data, file + '.json')
          this.addWatchFile(path)
          let records
          try { records = JSON.parse(await readFile(path, 'utf8'))[list] }
          catch (error) { if (error.code === 'ENOENT') continue; throw error }
          for (const url of new Set(records.map(item => item[field]).filter(Boolean))) {
            if (!URL.canParse(url)) continue
            const name = createHash('sha256').update(new URL(url).href).digest('hex') + '.webp'
            if (!files.has(name) || covers[url]) continue
            if (config.command === 'build') {
              const asset = 'assets/covers/' + name
              this.emitFile({ type: 'asset', fileName: asset, source: await readFile(join(directory, name)) })
              covers[url] = config.base + asset
            } else covers[url] = config.base + 'data/.reflection-thumbnails/' + name
          }
        }
      }
      return 'export default ' + JSON.stringify(covers)
    },
  }
}
