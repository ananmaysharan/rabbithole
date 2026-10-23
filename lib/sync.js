import fs from 'node:fs';
import path from 'node:path';

// Other people's channel lookups are the expensive part of a sync (one request
// per block), so they are reused for a week.
const FRESH_MS = 7 * 24 * 60 * 60 * 1000;

const slimUser = (u) => (u ? { id: u.id, slug: u.slug, name: u.name } : null);

const slimConnection = (c) =>
  c ? { id: c.id ?? null, connected_at: c.connected_at ?? null, connected_by: c.connected_by?.slug ?? null, position: c.position ?? null } : null;

export const slimChannel = (c) => ({
  id: c.id,
  type: 'Channel',
  slug: c.slug,
  title: c.title,
  description: c.description?.plain ?? null,
  owner: slimUser(c.owner),
  counts: c.counts ?? null,
  visibility: c.visibility ?? null,
  updated_at: c.updated_at ?? null,
  connection: slimConnection(c.connection),
});

export const slimBlock = (b) => ({
  id: b.id,
  type: b.type,
  title: b.title ?? null,
  description: b.description?.plain ?? null,
  content: b.content?.plain ?? null,
  source: b.source ? { url: b.source.url, title: b.source.title ?? null, provider: b.source.provider?.name ?? null } : null,
  image: b.image
    ? {
        small: b.image.small?.src ?? b.image.src ?? null,
        medium: b.image.medium?.src ?? b.image.src ?? null,
        large: b.image.large?.src ?? null,
        original: b.image.src ?? null,
        width: b.image.width ?? null,
        height: b.image.height ?? null,
      }
    : null,
  user: slimUser(b.user),
  created_at: b.created_at,
  connection: slimConnection(b.connection),
});

export function createSync({ arena, dataFile }) {
  const state = { running: false, step: '', done: 0, total: 0, error: null, started_at: null, finished_at: null, requests: 0 };

  function load() {
    try {
      return JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    } catch {
      return null;
    }
  }

  function persist(data) {
    fs.mkdirSync(path.dirname(dataFile), { recursive: true });
    fs.writeFileSync(dataFile, JSON.stringify(data));
  }

  async function run() {
    if (state.running) return state;
    Object.assign(state, { running: true, step: 'me', done: 0, total: 0, error: null, started_at: new Date().toISOString(), finished_at: null });
    const previous = load();
    try {
      const me = await arena.get('/v3/me');
      state.step = 'channels';
      const channels = (await arena.all(`/v3/users/${me.id}/contents`, { type: 'Channel' })).filter((c) => c.type === 'Channel');
      const data = { me: slimUser(me), synced_at: previous?.synced_at ?? null, channels: [], parents: {}, block_channels: {} };
      state.total = channels.length * 2;

      for (const ch of channels) {
        state.step = `contents: ${ch.title}`;
        const items = await arena.all(`/v3/channels/${ch.id}/contents`, { sort: 'position_asc' });
        data.channels.push({ ...slimChannel(ch), contents: items.map((it) => (it.type === 'Channel' ? slimChannel(it) : slimBlock(it))) });
        state.done++;
        state.step = `parents: ${ch.title}`;
        data.parents[ch.id] = (await arena.all(`/v3/channels/${ch.id}/connections`)).map(slimChannel);
        state.done++;
        state.requests = arena.requests;
      }

      const blockIds = [...new Set(data.channels.flatMap((c) => c.contents.filter((it) => it.type !== 'Channel').map((it) => it.id)))];
      state.total += blockIds.length;
      const now = Date.now();
      for (const id of blockIds) {
        state.step = `block ${id}`;
        const prev = previous?.block_channels?.[id];
        if (prev && now - Date.parse(prev.fetched_at) < FRESH_MS) {
          data.block_channels[id] = prev;
          state.done++;
          continue;
        }
        const res = await arena.get(`/v3/blocks/${id}/connections`, { filter: 'EXCLUDE_OWN', per: 100 });
        const found = res.data ?? [];
        data.block_channels[id] = {
          fetched_at: new Date().toISOString(),
          total: res.meta?.total_count ?? found.length,
          channels: found.filter((c) => c.owner?.id !== me.id).map(slimChannel),
        };
        state.done++;
        state.requests = arena.requests;
        if (state.done % 20 === 0) persist(data);
      }

      data.synced_at = new Date().toISOString();
      persist(data);
      state.step = 'done';
    } catch (err) {
      state.error = err?.message ?? String(err);
      state.step = 'error';
    } finally {
      arena.save();
      state.running = false;
      state.finished_at = new Date().toISOString();
      state.requests = arena.requests;
    }
    return state;
  }

  return { run, state, load, persist };
}
