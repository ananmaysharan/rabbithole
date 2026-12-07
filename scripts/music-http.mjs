import { setTimeout as wait } from 'node:timers/promises'
import { writeFile, rename } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'

// The importer and the local web server share one request budget per service.
const budget = new DatabaseSync(join(tmpdir(), 'rabbithole-api-' + userInfo().uid + '.sqlite'))
budget.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS requests (host TEXT PRIMARY KEY, next INTEGER)')
const reserve = budget.prepare(`INSERT INTO requests VALUES (?, ?) ON CONFLICT(host)
  DO UPDATE SET next = excluded.next WHERE next <= ?`)
const resume = budget.prepare('SELECT next FROM requests WHERE host = ?')
const postpone = budget.prepare('UPDATE requests SET next = max(next, ?) WHERE host = ?')

async function takeSlot(host) {
  for (;;) {
    const now = Date.now()
    if (reserve.run(host, now + 1250, now).changes) return
    await wait(Math.max(1, resume.get(host).next - now))
  }
}

export async function saveJson(path, data) {
  const temporary = new URL(path.href + '.' + process.pid)
  await writeFile(temporary, JSON.stringify(data) + '\n')
  await rename(temporary, path)
}

// Each service has its own queue. All requests, including retries, pass through it.
export function apiClient(headers = {}) {
  let queue = Promise.resolve()
  let next = 0
  async function request(url, options) {
    for (let attempt = 0; ; attempt++) {
      await wait(Math.max(0, next - Date.now()))
      await takeSlot(url.hostname)
      let response
      try {
        response = await fetch(url, {
          ...options, redirect: 'manual', signal: AbortSignal.timeout(45000),
          headers: { 'User-Agent': 'Rabbithole/0.1 (https://github.com/ananmaysharan/rabbithole)', ...headers, ...options?.headers },
        })
      } catch (error) {
        if (attempt >= 4) throw error
        next = Date.now() + 1000 * 2 ** attempt
        continue
      }
      if ([301, 302, 307, 308].includes(response.status)) {
        const target = response.headers.get('location')
        await response.body?.cancel()
        if (!target || attempt >= 4) throw new Error('Invalid API redirect')
        const redirected = new URL(target, url)
        if (redirected.origin !== url.origin) throw new Error('Unexpected API redirect')
        url = redirected
        continue
      }
      if (response.headers.get('x-ratelimit-remaining') === '0' || response.status === 429 || response.headers.has('retry-after')) {
        const reset = Number(response.headers.get('x-ratelimit-reset-in')) || 0
        const retry = response.headers.get('retry-after') || '0'
        const after = Number.isFinite(Number(retry)) ? Number(retry) : (Date.parse(retry) - Date.now()) / 1000
        next = Math.max(next, Date.now() + 1000 * (1 + Math.max(reset, after || 0)))
      }
      if (next > Date.now()) postpone.run(next, url.hostname)
      if (response.ok) {
        try { return await response.json() } catch (error) {
          if (attempt >= 4 || (options?.method && options.method !== 'GET')) throw error
          next = Date.now() + 1000 * 2 ** attempt
          continue
        }
      }
      await response.body?.cancel()
      if (attempt >= 4 || (response.status !== 429 && response.status < 500)) {
        throw Object.assign(new Error(url.hostname + ' HTTP ' + response.status), { status: response.status })
      }
      next = Math.max(next, Date.now() + 1000 * 2 ** attempt)
    }
  }
  return (url, options) => {
    const result = queue.then(() => request(url, options))
    queue = result.catch(() => {})
    return result
  }
}
