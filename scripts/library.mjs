import { readFile, rename, writeFile } from 'node:fs/promises'

const data = new URL('../data/', import.meta.url)

export async function watchedFilmIds() {
  const { watched } = JSON.parse(await readFile(new URL('letterboxd.json', data), 'utf8'))
  return [...new Set(watched.map(movie => String(movie.id)))]
}

export async function writeIndex(filename, value, space) {
  const output = new URL(filename, data)
  const temporary = new URL(output.href + '.' + process.pid)
  await writeFile(temporary, JSON.stringify(value, null, space) + '\n')
  await rename(temporary, output)
}
