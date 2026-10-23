import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Arena } from './lib/arena.js';
import { createSync, slimBlock, slimChannel } from './lib/sync.js';
import { buildGraph } from './lib/graph.js';
import { createCollect } from './lib/collect.js';

const root = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  // no .env file; ARENA_PAT may come from the environment
}
const token = process.env.ARENA_PAT;
if (!token) {
  console.error('ARENA_PAT is missing. Put it in .env');
  process.exit(1);
}

const dataDir = path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dataFile = path.join(dataDir, 'arena.json');
const arena = new Arena({ token, cacheFile: path.join(dataDir, 'cache.json') });
const sync = createSync({ arena, dataFile });
const collect = createCollect({ arena, sync });

// The stack is where collected items wait. It lives in a local file and
// nothing is written to Are.na until you say so.
const stackFile = path.join(dataDir, 'stack.json');
function loadStack() {
  try {
    return JSON.parse(fs.readFileSync(stackFile, 'utf8'));
  } catch {
    return [];
  }
}
function saveStack(items) {
  fs.writeFileSync(stackFile, JSON.stringify(items));
}

let graphCache = { mtime: 0, graph: null };
function graph() {
  let mtime;
  try {
    mtime = fs.statSync(dataFile).mtimeMs;
  } catch {
    return null;
  }
  if (graphCache.mtime !== mtime) graphCache = { mtime, graph: buildGraph(sync.load()) };
  return graphCache.graph;
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj));

function file(res, filePath) {
  let body;
  try {
    body = fs.readFileSync(filePath);
  } catch {
    return send(res, 404, 'not found', 'text/plain');
  }
  return send(res, 200, body, types[path.extname(filePath)] ?? 'application/octet-stream');
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let text = '';
    req.on('data', (chunk) => {
      text += chunk;
      if (text.length > 1_000_000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(text ? JSON.parse(text) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

const publicDir = path.join(root, 'public');

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (p === '/') return file(res, path.join(publicDir, 'index.html'));
  if (p === '/d3.min.js') return file(res, path.join(root, 'node_modules', 'd3', 'dist', 'd3.min.js'));
  if (p.startsWith('/public/')) {
    const full = path.normalize(path.join(root, p));
    if (!full.startsWith(publicDir + path.sep)) return send(res, 403, 'forbidden', 'text/plain');
    return file(res, full);
  }
  if (p === '/api/status') {
    const data = sync.load();
    return json(res, 200, {
      me: data?.me ?? null,
      synced_at: data?.synced_at ?? null,
      has_data: Boolean(data?.channels?.length),
      sync: sync.state,
      rate: { remaining: arena.remaining, limit: arena.limit, tier: arena.tier },
    });
  }
  if (p === '/api/sync' && req.method === 'POST') {
    sync.run();
    return json(res, 202, sync.state);
  }
  if (p === '/api/graph') {
    const g = graph();
    if (!g) return json(res, 404, { error: 'no data yet' });
    return json(res, 200, g);
  }
  const channel = p.match(/^\/api\/channel\/(\d+)(\/contents)?$/);
  if (channel) {
    if (channel[2]) {
      const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
      const body = await arena.get(`/v3/channels/${channel[1]}/contents`, { page, per: 100 });
      return json(res, 200, { data: (body.data ?? []).map((it) => (it.type === 'Channel' ? slimChannel(it) : slimBlock(it))), meta: body.meta ?? null });
    }
    return json(res, 200, slimChannel(await arena.get(`/v3/channels/${channel[1]}`)));
  }
  if (p === '/api/stack' && req.method === 'GET') return json(res, 200, loadStack());
  if (p === '/api/stack' && req.method === 'POST') {
    const body = await readJson(req);
    if (!body?.block?.id) return json(res, 400, { error: 'no block' });
    const items = loadStack().filter((s) => s.block.id !== body.block.id);
    items.push({ block: body.block, from: body.from ?? null, added_at: new Date().toISOString() });
    saveStack(items);
    return json(res, 200, items);
  }
  const stackItem = p.match(/^\/api\/stack\/(\d+)$/);
  if (stackItem && req.method === 'DELETE') {
    const items = loadStack().filter((s) => s.block.id !== Number(stackItem[1]));
    saveStack(items);
    return json(res, 200, items);
  }
  if (p === '/api/collect' && (req.method === 'POST' || req.method === 'DELETE')) {
    const body = await readJson(req);
    const out = req.method === 'POST' ? await collect.add(body) : await collect.remove(body);
    return json(res, 200, out);
  }
  return send(res, 404, 'not found', 'text/plain');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) json(res, err.status ?? 500, { error: err.message ?? String(err) });
  });
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, '127.0.0.1', () => console.log(`marginalia http://localhost:${port}`));
