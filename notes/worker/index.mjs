import { createHmac } from 'node:crypto';
import { equalSecret, sessionToken, validSession } from './auth.mjs';
import { createStore } from './store.mjs';

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};
function json(status, data, headers = {}) {
  return Response.json(data.error ? { ...data, message: data.error } : data, {
    status, headers: { ...securityHeaders, 'Cache-Control': 'no-store', ...headers },
  });
}
async function readJson(request) {
  if (!request.headers.get('content-type')?.includes('application/json')) throw { status: 415, message: 'Send a JSON body.' };
  const reader = request.body?.getReader();
  if (!reader) throw { status: 400, message: 'Invalid JSON.' };
  const chunks = []; let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 32768) { await reader.cancel(); throw { status: 413, message: 'That thought is too long.' }; }
    chunks.push(value);
  }
  const buffer = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder().decode(buffer)); }
  catch { throw { status: 400, message: 'Invalid JSON.' }; }
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/')) {
        const asset = await env.ASSETS.fetch(request);
        const response = new Response(asset.body, asset);
        for (const [key, value] of Object.entries(securityHeaders)) response.headers.set(key, value);
        response.headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
        return response;
      }
      if (!env.APP_PASSWORD || !env.CAPTURE_TOKEN || !env.SESSION_SECRET) return json(503, { error: 'Notes is not configured yet.' });
      const store = createStore(env.DB);
      const authorization = request.headers.get('authorization') ?? '';
      const capture = equalSecret(authorization.startsWith('Bearer ') ? authorization.slice(7) : '', env.CAPTURE_TOKEN);
      const browser = validSession(request.headers.get('cookie'), env.SESSION_SECRET);
      const origin = request.headers.get('origin');
      const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname);
      const allowedOrigin = env.APP_URL ? new URL(env.APP_URL).origin : url.origin;
      if (!['GET', 'HEAD'].includes(request.method) && origin && origin !== allowedOrigin && !(isLocal && origin === 'http://127.0.0.1:5178')) {
        return json(403, { error: 'This request came from another site.' });
      }
      if (url.pathname === '/api/login' && request.method === 'POST') {
        const ip = request.headers.get('cf-connecting-ip') ?? 'local';
        const key = createHmac('sha256', env.SESSION_SECRET).update(ip).digest('hex');
        if (!await store.loginAttempt(key)) return json(429, { error: 'Try again in a few minutes.' });
        const body = await readJson(request);
        if (typeof body?.password !== 'string' || !equalSecret(body.password, env.APP_PASSWORD)) return json(401, { error: 'That password didn’t match.' });
        await store.clearAttempts(key);
        return json(200, { ok: true }, { 'Set-Cookie': `loose_session=${sessionToken(env.SESSION_SECRET)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${isLocal ? '' : '; Secure'}` });
      }
      if (url.pathname === '/api/thoughts' && request.method === 'POST') {
        if (!capture) return json(401, { error: 'A capture key is required to add a thought.' });
        const body = await readJson(request);
        if (typeof body?.text !== 'string' || !body.text.trim()) return json(400, { error: 'Add a thought first.' });
        const text = body.text.trim();
        if (text.length > 4000) return json(400, { error: 'Keep it under 4,000 characters.' });
        const requestId = request.headers.get('idempotency-key');
        if (requestId !== null && (!requestId.length || requestId.length > 128)) return json(400, { error: 'Invalid request key.' });
        const { thought, created } = await store.add(text, 'shortcut', requestId);
        return json(created ? 201 : 200, { thought, message: 'Added.' });
      }
      if (url.pathname === '/api/thoughts' && request.method === 'GET') return json(200, { thoughts: await store.list() });
      if (!browser) return json(401, { error: 'Authentication is required for setup.' });
      if (url.pathname === '/api/setup' && request.method === 'GET') return json(200, { url: `${allowedOrigin}/api/thoughts`, token: env.CAPTURE_TOKEN, local: isLocal });
      return json(404, { error: 'Not found.' });
    } catch (error) {
      if (!error.status) console.error('Notes request failed:', error.message);
      return json(error.status ?? 500, { error: error.status ? error.message : 'Couldn’t save or load your thoughts. Try again.' });
    }
  },
};
