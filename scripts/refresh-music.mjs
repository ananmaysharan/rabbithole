import { spawnSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

// Only one refresh can publish the active account and its derived indexes at
// a time. SQLite releases this lock even when the importer is interrupted.
const data = new URL('../data/', import.meta.url)
await mkdir(data, { recursive: true })
const lock = new DatabaseSync(fileURLToPath(new URL('music-import.sqlite', data)))
try {
  lock.exec('BEGIN IMMEDIATE')
} catch (error) {
  lock.close()
  if (error.errcode === 5) throw new Error('Another music refresh is already running.')
  throw error
}

function run(script, ...args) {
  const path = fileURLToPath(new URL(script, import.meta.url))
  const result = spawnSync(process.execPath, [path, ...args], { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(script + ' failed')
}

try {
  if (!process.argv.includes('--index-only')) run('import-music.mjs', ...process.argv.slice(2))
  run('index-music.mjs')
  run('index-album-listens.mjs')
  run('index-album-covers.mjs')
  run('index-reflections.mjs', 'music')
  run('index-tracklists.mjs')
} finally {
  lock.close()
}
