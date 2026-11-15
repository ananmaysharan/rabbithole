const shape = row => row && ({ id: row.id, text: row.text, createdAt: row.created_at, source: row.source });

export function createStore(db) {
  return {
    async list() {
      const { results } = await db.prepare('SELECT * FROM thoughts ORDER BY created_at DESC, rowid DESC').all();
      return results.map(shape);
    },
    async add(text, source, requestId) {
      const thought = { id: crypto.randomUUID(), text, createdAt: new Date().toISOString(), source };
      // The unique key makes simultaneous retries atomic across Worker instances.
      const result = await db.prepare('INSERT INTO thoughts (id, text, created_at, source, request_id) VALUES (?, ?, ?, ?, ?) ON CONFLICT(request_id) DO NOTHING')
        .bind(thought.id, text, thought.createdAt, source, requestId).run();
      if (result.meta.changes) return { thought, created: true };
      const existing = shape(await db.prepare('SELECT * FROM thoughts WHERE request_id = ?').bind(requestId).first());
      if (!existing || existing.text !== text) throw { status: 409, message: 'This request key was already used.' };
      return { thought: existing, created: false };
    },
    async loginAttempt(key) {
      const now = Date.now();
      const result = await db.prepare(`INSERT INTO login_attempts (key, attempts, reset_at) VALUES (?, 1, ?)
        ON CONFLICT(key) DO UPDATE SET
          attempts = CASE WHEN reset_at <= ? THEN 1 ELSE attempts + 1 END,
          reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END
        RETURNING attempts`).bind(key, now + 300000, now, now, now + 300000).first();
      await db.prepare('DELETE FROM login_attempts WHERE reset_at < ?').bind(now - 300000).run();
      return result.attempts <= 10;
    },
    async clearAttempts(key) { await db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(key).run(); },
  };
}
