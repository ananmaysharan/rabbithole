// Collecting means connecting a block from someone else's channel to one of
// your channels on Are.na. The local data is updated right away so the graph
// shows it without a full sync.
export function createCollect({ arena, sync }) {
  const fail = (status, message) => Object.assign(new Error(message), { status });

  async function add({ block, channel_id, from_channel }) {
    if (!block?.id) throw fail(400, 'no block');
    const data = sync.load();
    if (!data) throw fail(409, 'no data yet');
    const channel = data.channels.find((c) => c.id === Number(channel_id));
    if (!channel) throw fail(400, 'unknown channel');
    let res;
    try {
      res = await arena.post('/v3/connections', { connectable_id: block.id, connectable_type: 'Block', channels: [{ id: channel.id }] });
    } catch (err) {
      if (err.status === 403) throw fail(403, 'the token is read only. make one with write scope');
      throw err;
    }
    const conn = res.data?.[0] ?? {};
    const item = {
      ...block,
      connection: {
        id: conn.id ?? null,
        connected_at: conn.connected_at ?? new Date().toISOString(),
        connected_by: data.me?.slug ?? null,
        position: conn.position ?? null,
      },
    };
    channel.contents = channel.contents.filter((it) => it.id !== block.id);
    channel.contents.unshift(item);
    if (channel.counts) {
      channel.counts.blocks = (channel.counts.blocks ?? 0) + 1;
      channel.counts.contents = (channel.counts.contents ?? 0) + 1;
    }
    if (!data.block_channels[block.id]) {
      data.block_channels[block.id] = {
        fetched_at: '1970-01-01T00:00:00.000Z',
        total: from_channel ? 1 : 0,
        channels: from_channel ? [from_channel] : [],
      };
    }
    sync.persist(data);
    return { connection_id: conn.id ?? null, channel_id: channel.id };
  }

  async function remove({ block_id, channel_id, connection_id }) {
    if (!connection_id) throw fail(400, 'no connection id for this block yet. sync, then try again');
    await arena.delete(`/v3/connections/${connection_id}`);
    const data = sync.load();
    const channel = data?.channels.find((c) => c.id === Number(channel_id));
    if (channel) {
      const before = channel.contents.length;
      channel.contents = channel.contents.filter((it) => it.id !== Number(block_id));
      if (channel.counts && channel.contents.length < before) {
        channel.counts.blocks = Math.max(0, (channel.counts.blocks ?? 1) - 1);
        channel.counts.contents = Math.max(0, (channel.counts.contents ?? 1) - 1);
      }
      sync.persist(data);
    }
    return { removed: true };
  }

  return { add, remove };
}
