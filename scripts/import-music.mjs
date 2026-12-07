import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { apiClient, saveJson } from './music-http.mjs'
import { normalizeListen, readExport } from './listenbrainz.mjs'

const token = process.env.LISTENBRAINZ_TOKEN?.trim()
if (!token) throw new Error('Set LISTENBRAINZ_TOKEN in .env.local.')
const headers = { Accept: 'application/json', Authorization: 'Token ' + token, 'User-Agent': 'Rabbithole/1.0 (https://github.com/ananmaysharan/rabbithole)' }
const base = new URL('https://api.listenbrainz.org/1/')
const request = apiClient(headers)
const api = (path, options) => request(new URL(path, base), options)
const { valid, user_name: username } = await api('validate-token')
if (!valid || !username) throw new Error('Invalid ListenBrainz token')
const user = 'user/' + encodeURIComponent(username) + '/'
const data = new URL('../data/', import.meta.url)
const accounts = new URL('listenbrainz/', data)
await mkdir(accounts, { recursive: true })
const local = new URL(encodeURIComponent(username) + '.json', accounts)
const snapshotVersion = 1
const count = async () => (await api(user + 'listen-count')).payload.count

// Page backwards only over the new tail. Re-read the last stored second so
// simultaneous listens retain their multiplicity when that boundary changes.
async function recent(plays, expected) {
  if (!plays?.length) return null
  const boundary = plays[0].time
  const fresh = []
  let before
  for (;;) {
    const query = new URLSearchParams({ count: '1000' })
    if (before) query.set('max_ts', before)
    else if (boundary > 1) query.set('min_ts', boundary - 1)
    const { payload } = await api(user + 'listens?' + query)
    const page = payload.listens.map(normalizeListen)
    fresh.push(...page.filter(p => p.time >= boundary))
    if (page.length < 1000 || page.at(-1).time < boundary) break
    before = page.at(-1).time
    if (fresh.length >= 10000) return null
  }
  const combined = [...fresh, ...plays.filter(p => p.time < boundary)].sort((a, b) => b.time - a.time)
  return combined.length === expected ? combined : null
}

async function fullExport(forceNew) {
  const jobs = await api('export/list')
  const full = jobs.filter(j => j.start_time == null && j.end_time == null)
  let job = full.find(j => ['waiting', 'in_progress'].includes(j.status))
  if (!job && !forceNew) job = full.find(j => j.status === 'completed' && Date.parse(j.available_until) > Date.now() && Date.now() - Date.parse(j.created) < 86400000)
  if (!job) {
    // Creation is non-idempotent. A later run can resume a pending export if
    // the server queued this request but the response was interrupted.
    const response = await fetch(new URL('export/', base), { method: 'POST', headers, redirect: 'error' })
    if (!response.ok) throw new Error('Export request HTTP ' + response.status)
    job = await response.json()
  }
  while (['waiting', 'in_progress'].includes(job.status)) {
    console.log('Waiting for ListenBrainz export', job.export_id)
    await wait(30000)
    job = await api('export/' + job.export_id)
  }
  if (job.status !== 'completed') throw new Error('ListenBrainz export failed')
  const tmp = await mkdtemp(join(tmpdir(), 'rabbithole-export-'))
  try {
    const path = join(tmp, 'history.zip')
    const response = await fetch(new URL('export/' + job.export_id + '/download', base), { headers: { ...headers, Accept: 'application/zip' }, redirect: 'error' })
    if (!response.ok) throw new Error('Export download HTTP ' + response.status)
    await pipeline(response.body, createWriteStream(path, { mode: 0o600 }))
    return await readExport(path, username)
  } finally { await rm(tmp, { recursive: true, force: true }) }
}

async function sync() {
  const force = process.argv.includes('--full')
  const expected = await count()
  if (expected === 0) return []
  if (!force) {
    let saved
    try { saved = JSON.parse(await readFile(local)) } catch (e) { if (e.code !== 'ENOENT') throw e }
    if (saved?.username === username && saved.source === 'listenbrainz' && saved.version === snapshotVersion) {
      const updated = await recent(saved.plays, expected)
      if (updated) return updated
    }
  }
  let plays = await fullExport(force)
  const current = await count()
  if (plays.length === current) return plays
  const updated = await recent(plays, current)
  if (updated) return updated
  if (!force) {
    plays = await fullExport(true)
    if (plays.length === await count()) return plays
  }
  throw new Error('ListenBrainz count and export differ. Retry the import to reconcile the account.')
}

const plays = await sync()
const snapshot = { source: 'listenbrainz', version: snapshotVersion, username, plays }
await saveJson(local, snapshot)
await saveJson(new URL('music-plays.json', data), snapshot)
console.log('Imported', plays.length, 'listens from', username)
