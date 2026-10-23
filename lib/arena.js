import fs from 'node:fs';

const BASE = 'https://api.are.na';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Client for the Are.na V3 API. Paces requests, waits out the per-minute
// limits using the X-RateLimit headers (reads and writes have separate
// budgets), and revalidates GETs with ETags so a re-sync costs little.
export class Arena {
  constructor({ token, cacheFile, minGapMs = 500 }) {
    this.token = token;
    this.cacheFile = cacheFile;
    this.minGapMs = minGapMs;
    this.cache = {};
    this.dirty = 0;
    this.lastAt = 0;
    this.buckets = {};
    this.limit = null;
    this.tier = null;
    this.requests = 0;
    try {
      this.cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    } catch {
      this.cache = {};
    }
  }

  get remaining() {
    return this.buckets['read-minute']?.remaining ?? null;
  }

  headers(extra = {}) {
    return { authorization: `Bearer ${this.token}`, 'user-agent': 'marginalia/0.1', accept: 'application/json', ...extra };
  }

  async get(pathname, params = {}) {
    const url = new URL(pathname, BASE);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
    const key = url.toString();
    for (let attempt = 0; attempt < 6; attempt++) {
      await this.pace(['read-minute']);
      const headers = this.headers();
      const cached = this.cache[key];
      if (cached?.etag) headers['if-none-match'] = cached.etag;
      const res = await fetch(key, { headers });
      this.requests++;
      this.readLimits(res.headers);
      if (res.status === 304 && cached) return cached.body;
      if (res.status === 429) {
        await this.waitForReset(res.headers);
        continue;
      }
      if (res.status >= 500 || res.status === 408) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw httpError(res.status, `${res.status} ${res.statusText} for ${url.pathname}`);
      const body = await res.json();
      const etag = res.headers.get('etag');
      if (etag) {
        this.cache[key] = { etag, body };
        this.dirty++;
        if (this.dirty >= 25) this.save();
      }
      return body;
    }
    throw new Error(`gave up on ${url.pathname}`);
  }

  post(pathname, body) {
    return this.send('POST', pathname, body);
  }

  delete(pathname) {
    return this.send('DELETE', pathname);
  }

  async send(method, pathname, body) {
    const url = new URL(pathname, BASE).toString();
    for (let attempt = 0; attempt < 4; attempt++) {
      await this.pace(['write-minute', 'write-hour']);
      const res = await fetch(url, {
        method,
        headers: this.headers(body ? { 'content-type': 'application/json' } : {}),
        body: body ? JSON.stringify(body) : undefined,
      });
      this.requests++;
      this.readLimits(res.headers);
      if (res.status === 429) {
        await this.waitForReset(res.headers);
        continue;
      }
      if (res.status >= 500) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      const text = await res.text();
      if (!res.ok) throw httpError(res.status, `${res.status} ${res.statusText} for ${method} ${pathname}: ${text.slice(0, 200)}`);
      return text ? JSON.parse(text) : {};
    }
    throw new Error(`gave up on ${method} ${pathname}`);
  }

  async *pages(pathname, params = {}) {
    let page = 1;
    for (;;) {
      const body = await this.get(pathname, { ...params, page, per: 100 });
      yield body;
      if (!body.meta?.has_more_pages) return;
      page = body.meta.next_page ?? page + 1;
    }
  }

  async all(pathname, params = {}) {
    const out = [];
    for await (const body of this.pages(pathname, params)) out.push(...(body.data ?? []));
    return out;
  }

  async pace(bucketNames) {
    const gap = this.lastAt + this.minGapMs - Date.now();
    if (gap > 0) await sleep(gap);
    for (const name of bucketNames) {
      const b = this.buckets[name];
      if (b && b.remaining <= 1 && b.resetAt > Date.now()) await sleep(b.resetAt - Date.now() + 500);
    }
    this.lastAt = Date.now();
  }

  readLimits(headers) {
    const bucket = headers.get('x-ratelimit-bucket') ?? 'read-minute';
    const remaining = headers.get('x-ratelimit-remaining');
    const reset = headers.get('x-ratelimit-reset');
    if (remaining !== null) {
      this.buckets[bucket] = { remaining: Number(remaining), resetAt: reset !== null ? Number(reset) * 1000 : 0 };
    }
    this.limit = headers.get('x-ratelimit-limit') ?? this.limit;
    this.tier = headers.get('x-ratelimit-tier') ?? this.tier;
  }

  async waitForReset(headers) {
    const reset = Number(headers.get('x-ratelimit-reset') ?? 0) * 1000;
    await sleep(reset > Date.now() ? reset - Date.now() + 500 : 60_000);
  }

  save() {
    if (!this.dirty) return;
    fs.writeFileSync(this.cacheFile, JSON.stringify(this.cache));
    this.dirty = 0;
  }
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}
