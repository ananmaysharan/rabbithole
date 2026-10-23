const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const grid = document.getElementById('grid');
const panel = document.getElementById('panel');
const statusEl = document.getElementById('status');
const userEl = document.getElementById('user');
const searchEl = document.getElementById('search');
const FONT = '14px Helvetica, Arial, sans-serif';
const MAP_OTHERS = 30;
const FOCUS_OTHERS = 15;
const MAX_GRID_PAGES = 10;

let G = null;
let byId = new Map();
let view = { mode: 'map', focus: null };
let sim = null;
let simNodes = [];
let simEdges = [];
let transform = d3.zoomIdentity;
let hover = null;
let syncStarted = false;
let gridLoad = 0;
let stack = [];
const stackEl = document.getElementById('stack');
const images = new Map();
const dpr = window.devicePixelRatio || 1;

// ---------- status and sync ----------

async function status() {
  const s = await (await fetch('/api/status')).json();
  userEl.textContent = s.me?.slug ?? '';
  if (s.sync.running) {
    statusEl.textContent = `${s.sync.step} ${s.sync.done}/${s.sync.total}`;
    if (s.has_data && !G) await loadGraph();
    setTimeout(status, 1500);
    return;
  }
  if (s.sync.error) statusEl.textContent = `error: ${s.sync.error}`;
  else if (s.synced_at && !statusEl.textContent.endsWith('in stack')) statusEl.textContent = `synced ${new Date(s.synced_at).toLocaleString()}`;
  if (s.has_data) {
    if (!G || G.synced_at !== s.synced_at) await loadGraph();
  } else if (!s.sync.error && !syncStarted) {
    startSync();
  }
}

async function startSync() {
  syncStarted = true;
  await fetch('/api/sync', { method: 'POST' });
  status();
}

document.getElementById('sync').onclick = startSync;

async function loadGraph({ rerender = true } = {}) {
  G = await (await fetch('/api/graph')).json();
  byId = new Map(G.nodes.map((n) => [n.id, n]));
  for (const n of G.nodes) {
    n.hay = [n.title, n.description, n.content, n.source?.url, n.source?.provider, n.owner?.slug, n.slug]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
  }
  if (rerender) render();
}

// ---------- navigation (the hash is the history) ----------

const currentHash = () => decodeURIComponent(location.hash.replace(/^#/, ''));

function navigate(id) {
  if ((id ?? '') === currentHash()) {
    render();
    return;
  }
  location.hash = id ? `#${id}` : '';
}

function render() {
  if (!G) return;
  searchEl.value = '';
  const id = currentHash();
  if (id === 'stack') showStack();
  else if (id && byId.has(id)) showFocus(id);
  else if (/^c\d+$/.test(id)) showRemoteChannel(Number(id.slice(1)));
  else showMap();
}

window.addEventListener('hashchange', render);
document.getElementById('back').onclick = () => history.back();
document.getElementById('forward').onclick = () => history.forward();

// ---------- helpers ----------

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'onclick') node.onclick = v;
    else if (k === 'onchange') node.onchange = v;
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return node;
}

const label = (n) => n.title || (n.kind === 'block' || n.type !== 'Channel' ? (n.type || '').toLowerCase() : n.slug) || '';
const cut = (s, max = 40) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const fullImage = (n) => n.image?.original || n.image?.large || n.image?.medium || n.image?.small || null;
const link = (n) => el('a', { href: n.url, target: '_blank', rel: 'noopener' }, 'are.na');

function radius(n) {
  if (n.kind === 'channel') return 8 + 2 * Math.sqrt(n.blocks.length);
  if (n.kind === 'other') return 6 + 0.6 * Math.sqrt(Math.min(n.counts?.contents ?? 0, 900));
  if (view.mode === 'focus' && n.id === view.focus) return 60;
  return 16;
}

function image(n) {
  const src = n.image?.small;
  if (!src) return null;
  let im = images.get(n.id);
  if (!im) {
    im = new Image();
    im.onload = () => draw();
    im.src = src;
    images.set(n.id, im);
  }
  return im.complete && im.naturalWidth ? im : null;
}

function showCanvas() {
  gridLoad++;
  if (!canvas.hidden) return;
  canvas.hidden = false;
  grid.hidden = true;
  resize();
}

// ---------- graph views ----------

function showMap() {
  showCanvas();
  view = { mode: 'map', focus: null };
  const channels = G.nodes.filter((n) => n.kind === 'channel');
  const nested = new Set(
    G.edges.filter((e) => e.kind === 'inside').flatMap((e) => [e.source, e.target]).filter((id) => byId.get(id)?.kind === 'other'),
  );
  const others = G.nodes.filter((n) => n.kind === 'other' && ((n.rank && n.rank <= MAP_OTHERS) || nested.has(n.id)));
  const ids = new Set([...channels, ...others].map((n) => n.id));
  const edges = G.edges.filter((e) => ['shares', 'inside', 'overlaps'].includes(e.kind) && ids.has(e.source) && ids.has(e.target));
  layout([...channels, ...others], edges, null);
  renderMargin();
}

function showFocus(id) {
  const n = byId.get(id);
  if (!n) return;
  if (n.kind === 'other') {
    showChannelGrid(n);
    return;
  }
  showCanvas();
  view = { mode: 'focus', focus: id };
  let edges = [];
  if (n.kind === 'channel') {
    const top = topOthers(G.edges.filter((e) => e.kind === 'overlaps' && e.target === id).map((e) => e.source), FOCUS_OTHERS);
    edges = G.edges.filter(
      (e) =>
        (e.kind === 'contains' && e.source === id) ||
        ((e.kind === 'shares' || e.kind === 'inside') && (e.source === id || e.target === id)) ||
        (e.kind === 'overlaps' && e.target === id && top.has(e.source)),
    );
  } else {
    const top = topOthers(n.others, FOCUS_OTHERS);
    edges = G.edges.filter((e) => (e.kind === 'contains' && e.target === id) || (e.kind === 'appears_in' && e.source === id && top.has(e.target)));
  }
  const ids = new Set([id]);
  for (const e of edges) {
    ids.add(e.source);
    ids.add(e.target);
  }
  const nodes = [...ids].map((x) => byId.get(x)).filter(Boolean);
  layout(nodes, edges, n);
  renderFocus(n);
}

function topOthers(ids, limit) {
  return new Set(
    ids
      .map((x) => byId.get(x))
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((o) => o.id),
  );
}

function layout(nodes, edges, center) {
  simNodes = nodes;
  simEdges = edges.map((e) => ({ ...e }));
  const w = canvas.width / dpr;
  const h = canvas.height / dpr;
  for (const n of nodes) {
    if (n.x == null) {
      n.x = w / 2 + (Math.random() - 0.5) * 300;
      n.y = h / 2 + (Math.random() - 0.5) * 300;
    }
    n.fx = null;
    n.fy = null;
  }
  if (center) {
    center.x = w / 2;
    center.y = h / 2;
    center.fx = w / 2;
    center.fy = h / 2;
  }
  if (sim) sim.stop();
  sim = d3
    .forceSimulation(simNodes)
    .force(
      'link',
      d3
        .forceLink(simEdges)
        .id((d) => d.id)
        .distance((e) => (e.kind === 'contains' ? 90 : e.kind === 'appears_in' ? 110 : e.kind === 'shares' ? 110 : 150))
        .strength((e) => (e.kind === 'shares' ? 0.5 : 0.2)),
    )
    .force('charge', d3.forceManyBody().strength(view.mode === 'map' ? -400 : -250))
    .force('center', d3.forceCenter(w / 2, h / 2))
    .force('collide', d3.forceCollide((n) => radius(n) + 10))
    .alphaDecay(0.05)
    .alpha(1)
    .on('tick', draw)
    .on('end', fit);
  d3.select(canvas).call(zoom.transform, d3.zoomIdentity);
}

// ---------- grid view for someone else's channel ----------

async function showRemoteChannel(arenaId) {
  const res = await fetch(`/api/channel/${arenaId}`);
  if (!res.ok) {
    showMap();
    return;
  }
  const c = await res.json();
  showChannelGrid({
    id: `c${c.id}`,
    kind: 'other',
    arena_id: c.id,
    slug: c.slug,
    title: c.title,
    description: c.description,
    owner: c.owner,
    counts: c.counts,
    visibility: c.visibility,
    shared: [],
    by_channel: {},
    url: `https://www.are.na/${c.owner?.slug ?? ''}/${c.slug}`,
  });
}

async function showChannelGrid(n) {
  view = { mode: 'channel', focus: n.id, node: n };
  canvas.hidden = true;
  grid.hidden = false;
  grid.replaceChildren();
  grid.scrollTop = 0;
  renderOther(n);
  const load = ++gridLoad;
  for (let page = 1; page <= MAX_GRID_PAGES; page++) {
    const res = await fetch(`/api/channel/${n.arena_id}/contents?page=${page}`);
    if (load !== gridLoad) return;
    if (!res.ok) {
      statusEl.textContent = (await res.json()).error ?? 'could not load';
      return;
    }
    const body = await res.json();
    for (const it of body.data) grid.append(cell(it, n));
    if (!body.meta?.has_more_pages) break;
  }
}

function cell(it, other) {
  if (it.type === 'Channel') {
    return el('div', { class: 'cell channel', title: it.title, onclick: () => navigate(`c${it.id}`) }, el('div', { class: 'celltext' }, it.title));
  }
  const c = el('div', { class: 'cell', title: label(it), 'data-block': it.id });
  if (it.image?.small) c.append(el('img', { src: it.image.small, alt: '', loading: 'lazy' }));
  else c.append(el('div', { class: 'celltext' }, cut(it.title || it.content || it.description || it.type, 160)));
  c.classList.toggle('collected', inStack(it.id));
  c.classList.toggle('mine', byId.has(`b${it.id}`));
  c.onclick = () => toggleStack(it, other, c);
  return c;
}

const inStack = (id) => stack.some((s) => s.block.id === id);

function restyleCells() {
  for (const c of grid.querySelectorAll('.cell[data-block]')) {
    c.classList.toggle('collected', inStack(Number(c.dataset.block)));
    c.classList.toggle('mine', byId.has(`b${c.dataset.block}`));
  }
}

// ---------- the stack ----------

async function loadStack() {
  stack = await (await fetch('/api/stack')).json();
  renderStack();
}

async function toggleStack(it, other, c) {
  // Ask the server first, so a stale copy of the stack in this tab cannot
  // flip an add into a remove.
  stack = await (await fetch('/api/stack')).json();
  if (inStack(it.id)) {
    stack = await (await fetch(`/api/stack/${it.id}`, { method: 'DELETE' })).json();
    if (view.mode === 'stack') c.remove();
  } else {
    const from = other ? { id: other.arena_id, slug: other.slug, title: other.title, owner: other.owner ?? null } : null;
    const res = await fetch('/api/stack', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ block: it, from }) });
    stack = await res.json();
  }
  statusEl.textContent = `${stack.length} in stack`;
  renderStack();
  restyleCells();
  if (view.mode === 'stack') renderStackPanel();
}

function stackThumb(it, cls) {
  const d = el('div', { class: cls, title: label(it) });
  if (it.image?.small) d.append(el('img', { src: it.image.small, alt: '' }));
  else d.append(el('div', { class: 'celltext' }, cut(it.title || it.content || it.description || it.type, 40)));
  return d;
}

// Each thumbnail sits on the same spot with a fixed pseudo-random tilt and a
// few pixels of drift, derived from the block id so the pile looks the same
// after a reload.
function renderStack() {
  const shown = stack.slice(-12);
  stackEl.replaceChildren(
    ...shown.map((s, i) => {
      const d = stackThumb(s.block, 'stackitem');
      const r1 = ((s.block.id * 9301 + 49297) % 233280) / 233280;
      const r2 = ((s.block.id * 7919 + 104729) % 233280) / 233280;
      const r3 = ((s.block.id * 4241 + 17389) % 233280) / 233280;
      const angle = (r1 * 40 - 20).toFixed(1);
      const dx = (r2 * 8 - 4).toFixed(1);
      const dy = (r3 * 8 - 4).toFixed(1);
      d.setAttribute('style', `transform: translate(${dx}px, ${dy}px) rotate(${angle}deg); z-index:${i + 1}`);
      return d;
    }),
  );
}

stackEl.onclick = () => navigate('stack');

function showStack() {
  gridLoad++;
  view = { mode: 'stack', focus: null };
  canvas.hidden = true;
  grid.hidden = false;
  grid.scrollTop = 0;
  grid.replaceChildren(...[...stack].reverse().map((s) => cell(s.block, s.from ? { arena_id: s.from.id, slug: s.from.slug, title: s.from.title, owner: s.from.owner } : null)));
  renderStackPanel();
}

function renderStackPanel() {
  const rows = [item({}, `${stack.length} in stack`)];
  for (const s of [...stack].reverse()) {
    const from = s.from ? ` (from ${s.from.title})` : '';
    rows.push(item({ class: s.from ? 'click' : '', onclick: () => s.from && navigate(`c${s.from.id}`) }, label(s.block) + from));
  }
  panel.replaceChildren(el('ul', {}, rows));
}

// ---------- drawing ----------

function resize() {
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  if (sim) {
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    sim.force('center', d3.forceCenter(w / 2, h / 2));
    const center = simNodes.find((n) => n.fx != null);
    if (center) {
      center.fx = w / 2;
      center.fy = h / 2;
    }
    sim.alpha(0.3).restart();
  }
  draw();
}

// Zoom so every node is on screen once the layout has settled.
function fit() {
  if (!simNodes.length || canvas.hidden) return;
  const w = canvas.width / dpr;
  const h = canvas.height / dpr;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const n of simNodes) {
    const r = radius(n) + 8;
    x0 = Math.min(x0, n.x - r);
    y0 = Math.min(y0, n.y - r);
    x1 = Math.max(x1, n.x + r + 120);
    y1 = Math.max(y1, n.y + r);
  }
  const k = Math.min(1.5, 0.9 * Math.min(w / (x1 - x0), h / (y1 - y0)));
  const tx = w / 2 - (k * (x0 + x1)) / 2;
  const ty = h / 2 - (k * (y0 + y1)) / 2;
  d3.select(canvas).call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(k));
}

function draw() {
  if (canvas.hidden) return;
  const w = canvas.width / dpr;
  const h = canvas.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  const t = transform;
  const sx = (x) => t.x + t.k * x;
  const sy = (y) => t.y + t.k * y;

  ctx.strokeStyle = '#000';
  for (const e of simEdges) {
    const a = e.source;
    const b = e.target;
    if (typeof a !== 'object' || a.x == null || b.x == null) continue;
    if (e.kind === 'shares') {
      ctx.setLineDash([]);
      ctx.lineWidth = Math.min(6, e.weight);
    } else if (e.kind === 'inside') {
      ctx.setLineDash([2, 4]);
      ctx.lineWidth = 1;
    } else if (e.kind === 'contains') {
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
    } else {
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1;
    }
    ctx.beginPath();
    ctx.moveTo(sx(a.x), sy(a.y));
    ctx.lineTo(sx(b.x), sy(b.y));
    ctx.stroke();
  }
  ctx.setLineDash([]);

  ctx.font = FONT;
  ctx.textBaseline = 'middle';
  for (const n of simNodes) {
    if (n.x == null) continue;
    drawNode(n, sx(n.x), sy(n.y), radius(n) * t.k);
  }
}

function drawNode(n, x, y, r) {
  const isHover = hover === n;
  const isFocus = view.mode === 'focus' && n.id === view.focus;
  ctx.lineWidth = isHover ? 3 : 1;
  ctx.strokeStyle = '#000';
  if (n.kind === 'channel') {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#000';
    ctx.fill();
    if (isHover || isFocus) {
      ctx.beginPath();
      ctx.arc(x, y, r + 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    text(cut(label(n)), x + r + 6, y);
  } else if (n.kind === 'other') {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    text(cut(label(n)), x + r + 6, y);
  } else {
    const s = r * 2;
    const im = image(n);
    if (im) {
      const side = Math.min(im.naturalWidth, im.naturalHeight);
      const cx = (im.naturalWidth - side) / 2;
      const cy = (im.naturalHeight - side) / 2;
      ctx.drawImage(im, cx, cy, side, side, x - r, y - r, s, s);
      ctx.strokeRect(x - r, y - r, s, s);
    } else {
      ctx.fillStyle = '#fff';
      ctx.fillRect(x - r, y - r, s, s);
      ctx.strokeRect(x - r, y - r, s, s);
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(x, y, Math.max(2, r / 4), 0, Math.PI * 2);
      ctx.fill();
    }
    if (isHover || isFocus) text(cut(label(n)), x + r + 6, y);
  }
}

function text(str, x, y) {
  ctx.font = FONT;
  const w = ctx.measureText(str).width;
  ctx.fillStyle = '#fff';
  ctx.fillRect(x - 2, y - 9, w + 4, 18);
  ctx.fillStyle = '#000';
  ctx.fillText(str, x, y);
}

// ---------- panel ----------

function renderMargin() {
  panel.replaceChildren(
    el(
      'ul',
      {},
      G.margin.slice(0, 120).map((m) => el('li', { class: 'click', onclick: () => navigate(m.node) }, m.text)),
    ),
  );
}

function item(props, children) {
  return el('li', props, children);
}

// A thumbnail or large image links to the full-size file. The click stops
// there so the row underneath does not also navigate.
function imageLink(n, cls) {
  return el(
    'a',
    { href: fullImage(n), target: '_blank', rel: 'noopener', onclick: (ev) => ev.stopPropagation() },
    el('img', { class: cls, src: cls === 'thumb' ? n.image.small : n.image.medium || n.image.small, alt: '' }),
  );
}

function nodeItem(n, extra = '') {
  if (!n) return item({}, '');
  const parts = [];
  if (n.kind === 'block' && n.image?.small) parts.push(imageLink(n, 'thumb'));
  parts.push(label(n) + extra);
  return item({ class: 'click', onclick: () => navigate(n.id) }, parts);
}

function renderFocus(n) {
  const rows = [];
  if (n.kind === 'channel') {
    rows.push(item({}, [`${n.title}, ${n.blocks.length} blocks, ${n.visibility}. `, link(n)]));
    if (n.description) rows.push(item({}, n.description));
    for (const m of G.margin.filter((m) => m.node === n.id || m.node2 === n.id)) {
      rows.push(item({ class: 'click', onclick: () => navigate(m.node === n.id ? m.node2 ?? m.node : m.node) }, m.text));
    }
    for (const bid of n.blocks) rows.push(nodeItem(byId.get(bid)));
  } else {
    if (n.image?.small) rows.push(item({}, imageLink(n, 'large')));
    rows.push(item({}, [`${label(n)} (${n.type.toLowerCase()}). `, link(n)]));
    if (n.source?.url) rows.push(item({}, el('a', { href: n.source.url, target: '_blank', rel: 'noopener' }, n.source.provider || n.source.url)));
    if (n.description) rows.push(item({}, cut(n.description, 600)));
    if (n.content) rows.push(item({}, cut(n.content, 600)));
    if (n.user?.slug && n.user.id !== G.me?.id) rows.push(item({}, `added to are.na by ${n.user.slug}`));
    for (const cid of n.channels) rows.push(nodeItem(byId.get(cid), ' (yours)'));
    const others = [...n.others].map((id) => byId.get(id)).sort((a, b) => b.score - a.score);
    if (n.popularity) rows.push(item({}, `in ${n.popularity} other channel${n.popularity === 1 ? '' : 's'} on are.na`));
    for (const o of others) rows.push(nodeItem(o, ` (${o.owner?.slug ?? 'unknown'}, ${o.counts?.contents ?? '?'} items)`));
  }
  panel.replaceChildren(el('ul', {}, rows));
}

function renderOther(n) {
  const rows = [];
  rows.push(item({}, [`${n.title} (${n.owner?.slug ?? 'unknown'}, ${n.counts?.contents ?? '?'} items). `, link(n)]));
  if (n.description) rows.push(item({}, cut(n.description, 600)));
  for (const m of G.margin.filter((m) => m.node === n.id || m.node2 === n.id)) rows.push(item({}, m.text));
  for (const bid of n.shared ?? []) rows.push(nodeItem(byId.get(bid)));
  for (const cid of Object.keys(n.by_channel ?? {})) rows.push(nodeItem(byId.get(cid), ` (yours, ${n.by_channel[cid]} shared)`));
  panel.replaceChildren(el('ul', {}, rows));
}

function renderSearch(q) {
  const hits = G.nodes.filter((n) => n.hay.includes(q)).slice(0, 80);
  panel.replaceChildren(
    el(
      'ul',
      {},
      hits.length
        ? hits.map((n) => nodeItem(n, n.kind === 'other' ? ` (${n.owner?.slug ?? 'unknown'})` : n.kind === 'channel' ? ' (yours)' : ''))
        : [item({}, 'nothing')],
    ),
  );
}

// ---------- interaction ----------

const zoom = d3
  .zoom()
  .scaleExtent([0.2, 6])
  .on('zoom', (ev) => {
    transform = ev.transform;
    draw();
  });
d3.select(canvas).call(zoom);

function nodeAt(px, py) {
  const t = transform;
  let best = null;
  let bestD = Infinity;
  for (const n of simNodes) {
    if (n.x == null) continue;
    const dx = px - (t.x + t.k * n.x);
    const dy = py - (t.y + t.k * n.y);
    const d = Math.hypot(dx, dy);
    const r = Math.max(8, radius(n) * t.k);
    if (d <= r && d < bestD) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

canvas.addEventListener('mousemove', (ev) => {
  const n = nodeAt(ev.offsetX, ev.offsetY);
  if (n !== hover) {
    hover = n;
    canvas.classList.toggle('hover', Boolean(n));
    draw();
  }
});
canvas.addEventListener('mouseleave', () => {
  hover = null;
  canvas.classList.remove('hover');
  draw();
});
canvas.addEventListener('click', (ev) => {
  const n = nodeAt(ev.offsetX, ev.offsetY);
  if (n) navigate(n.id);
});

document.getElementById('map').onclick = (ev) => {
  ev.preventDefault();
  navigate(null);
};
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && G) {
    searchEl.blur();
    navigate(null);
  }
});
searchEl.addEventListener('input', () => {
  if (!G) return;
  const q = searchEl.value.trim().toLowerCase();
  if (!q) {
    if (view.mode === 'map') renderMargin();
    else if (view.mode === 'channel') renderOther(view.node);
    else if (view.mode === 'stack') renderStackPanel();
    else renderFocus(byId.get(view.focus));
    return;
  }
  renderSearch(q);
});

window.addEventListener('resize', resize);
resize();
loadStack();
status();
