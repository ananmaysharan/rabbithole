// Turns the synced Are.na data into nodes, edges, and ranked margin sentences.
//
// Node kinds: channel (yours), block, other (someone else's channel).
// Edge kinds:
//   contains   channel -> block, straight from Are.na
//   inside     child channel -> parent channel, straight from Are.na
//   shares     two of your channels hold the same block(s)
//   appears_in your block -> someone else's channel, weight discounted by
//              how many channels the block is in overall
//   overlaps   someone else's channel -> your channel, weight = shared blocks
export function buildGraph(data) {
  if (!data?.channels?.length) return null;
  const meId = data.me?.id;
  const meSlug = data.me?.slug ?? '';
  const nodes = new Map();
  const edges = [];
  const mine = new Map();
  const others = new Map();

  for (const ch of data.channels) {
    const node = {
      id: `c${ch.id}`,
      kind: 'channel',
      arena_id: ch.id,
      slug: ch.slug,
      title: ch.title,
      description: ch.description,
      counts: ch.counts,
      visibility: ch.visibility,
      blocks: [],
      children: [],
      url: `https://www.are.na/${meSlug}/${ch.slug}`,
    };
    nodes.set(node.id, node);
    mine.set(ch.id, node);
  }

  const other = (c) => {
    const id = `c${c.id}`;
    let node = nodes.get(id);
    if (node) return node;
    node = {
      id,
      kind: 'other',
      arena_id: c.id,
      slug: c.slug,
      title: c.title,
      description: c.description,
      owner: c.owner,
      counts: c.counts,
      visibility: c.visibility,
      score: 0,
      rank: null,
      shared: [],
      by_channel: {},
      url: `https://www.are.na/${c.owner?.slug ?? ''}/${c.slug}`,
    };
    nodes.set(id, node);
    others.set(c.id, node);
    return node;
  };

  const hasInside = (child, parent) => edges.some((e) => e.kind === 'inside' && e.source === child && e.target === parent);

  for (const ch of data.channels) {
    const cn = mine.get(ch.id);
    for (const it of ch.contents) {
      if (it.type === 'Channel') {
        const child = mine.get(it.id) ?? other(it);
        cn.children.push(child.id);
        if (!hasInside(child.id, cn.id)) {
          edges.push({ source: child.id, target: cn.id, kind: 'inside', weight: 1, text: `${it.title} is inside ${ch.title}` });
        }
        continue;
      }
      const bid = `b${it.id}`;
      let bn = nodes.get(bid);
      if (!bn) {
        bn = {
          id: bid,
          kind: 'block',
          arena_id: it.id,
          type: it.type,
          title: it.title,
          description: it.description,
          content: it.content,
          source: it.source,
          image: it.image,
          user: it.user,
          created_at: it.created_at,
          popularity: 0,
          channels: [],
          connections: {},
          others: [],
          url: `https://www.are.na/block/${it.id}`,
        };
        nodes.set(bid, bn);
      }
      if (!bn.channels.includes(cn.id)) bn.channels.push(cn.id);
      bn.connections[cn.id] = it.connection?.id ?? null;
      cn.blocks.push(bid);
      edges.push({
        source: cn.id,
        target: bid,
        kind: 'contains',
        weight: 1,
        connected_at: it.connection?.connected_at ?? null,
        connected_by: it.connection?.connected_by ?? null,
      });
    }
  }

  for (const [chId, parents] of Object.entries(data.parents ?? {})) {
    const cn = mine.get(Number(chId));
    if (!cn) continue;
    for (const p of parents) {
      const pn = mine.get(p.id) ?? other(p);
      if (hasInside(cn.id, pn.id)) continue;
      edges.push({ source: cn.id, target: pn.id, kind: 'inside', weight: 1, text: `${cn.title} is inside ${p.title}` });
    }
  }

  const pairs = new Map();
  for (const bn of nodes.values()) {
    if (bn.kind !== 'block') continue;
    const cs = [...bn.channels].sort();
    for (let i = 0; i < cs.length; i++) {
      for (let j = i + 1; j < cs.length; j++) {
        const key = `${cs[i]}|${cs[j]}`;
        const pair = pairs.get(key) ?? { a: cs[i], b: cs[j], blocks: [] };
        pair.blocks.push(bn.id);
        pairs.set(key, pair);
      }
    }
  }
  for (const pair of pairs.values()) {
    const a = nodes.get(pair.a);
    const b = nodes.get(pair.b);
    const n = pair.blocks.length;
    edges.push({ source: pair.a, target: pair.b, kind: 'shares', weight: n, blocks: pair.blocks, text: `${a.title} and ${b.title} share ${n} block${n === 1 ? '' : 's'}` });
  }

  for (const [rawId, rec] of Object.entries(data.block_channels ?? {})) {
    const bn = nodes.get(`b${rawId}`);
    if (!bn) continue;
    const popularity = rec.total ?? rec.channels.length;
    bn.popularity = popularity;
    const w = 1 / Math.log(2 + popularity);
    for (const c of rec.channels) {
      if (c.owner?.id === meId) continue;
      const on = other(c);
      if (!on.shared.includes(bn.id)) {
        on.shared.push(bn.id);
        on.score += w;
        for (const cid of bn.channels) on.by_channel[cid] = (on.by_channel[cid] ?? 0) + 1;
        edges.push({ source: bn.id, target: on.id, kind: 'appears_in', weight: w });
      }
      if (!bn.others.includes(on.id)) bn.others.push(on.id);
    }
  }

  for (const on of others.values()) {
    const size = on.counts?.contents ?? 0;
    const sizePenalty = size > 500 ? 0.5 : size > 200 ? 0.75 : 1;
    const bridge = Object.keys(on.by_channel).length >= 2 ? 1.5 : 1;
    on.score = on.score * sizePenalty * bridge;
    for (const [cid, n] of Object.entries(on.by_channel)) {
      edges.push({ source: on.id, target: cid, kind: 'overlaps', weight: n });
    }
  }
  const ranked = [...others.values()].filter((o) => o.shared.length).sort((a, b) => b.score - a.score);
  ranked.forEach((o, i) => (o.rank = i + 1));

  const margin = [];
  for (const on of ranked) {
    const from = Object.keys(on.by_channel).map((id) => nodes.get(id)?.title).filter(Boolean);
    const k = on.shared.length;
    margin.push({
      kind: 'other',
      node: on.id,
      score: on.score,
      text: `${on.title} (${on.owner?.slug ?? 'unknown'}, ${on.counts?.contents ?? '?'} items) contains ${k} of your block${k === 1 ? '' : 's'} from ${from.join(', ')}`,
    });
  }
  for (const e of edges) {
    if (e.kind === 'shares') margin.push({ kind: 'shares', node: e.source, node2: e.target, score: e.weight, text: e.text });
    if (e.kind === 'inside') margin.push({ kind: 'inside', node: e.source, node2: e.target, score: 0.9, text: e.text });
  }
  margin.sort((a, b) => b.score - a.score);

  return { me: data.me, synced_at: data.synced_at, nodes: [...nodes.values()], edges, margin };
}
