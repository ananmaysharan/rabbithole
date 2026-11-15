import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import worker from './index.mjs';

let platform;
let env;
before(async () => {
  platform = await getPlatformProxy({ configPath: 'wrangler.jsonc', persist: false });
  env = { ...platform.env, APP_PASSWORD: 'test-password-long-enough', CAPTURE_TOKEN: 'capture-test-key', SESSION_SECRET: 'session-test-secret' };
  for (const sql of readFileSync('migrations/0001_notes.sql', 'utf8').split(';').filter(s => s.trim())) await env.DB.prepare(sql).run();
});
after(async () => { await platform?.dispose(); });
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM thoughts').run();
  await env.DB.prepare('DELETE FROM login_attempts').run();
});
const request = (path, options = {}) => worker.fetch(new Request(`https://notes.example${path}`, options), env);
const post = (body, headers = {}) => request('/api/thoughts', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer capture-test-key', ...headers }, body: JSON.stringify(body) });
async function login() {
  const response = await request('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: env.APP_PASSWORD }) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.match(response.headers.get('set-cookie'), /; Secure/);
  return response.headers.get('set-cookie').split(';')[0];
}

test('Notes are public to read, while capture and setup stay protected', async () => {
  for (const path of ['/api/setup']) {
    assert.equal((await request(path)).status, 401);
    assert.equal((await request(path, { headers: { Authorization: 'Bearer capture-test-key' } })).status, 401);
  }
  assert.equal((await post({ text: 'No access' }, { Authorization: 'Bearer incorrect' })).status, 401);
  const response = await post({ text: '  Call the dentist  ' });
  assert.equal(response.status, 201);
  const { thought } = await response.json();
  assert.equal(thought.text, 'Call the dentist');
  assert.equal(thought.source, 'shortcut');
  const publicResponse = await request('/api/thoughts');
  assert.equal(publicResponse.status, 200);
  const list = await publicResponse.json();
  assert.equal((await post({ text: 'No key' }, { Authorization: '' })).status, 401);
  assert.equal(list.thoughts[0].id, thought.id);
});

test('Concurrent retries create one card in D1', async () => {
  const responses = await Promise.all(Array.from({ length: 5 }, () => post({ text: 'Remember this' }, { 'Idempotency-Key': 'retry-1' })));
  assert.equal(responses.filter(r => r.status === 201).length, 1);
  assert.equal(responses.filter(r => r.status === 200).length, 4);
  const ids = await Promise.all(responses.map(async r => (await r.json()).thought.id));
  assert.equal(new Set(ids).size, 1);
  assert.equal((await post({ text: 'Different' }, { 'Idempotency-Key': 'retry-1' })).status, 409);
});

test('Rejects empty, malformed and oversized input', async () => {
  for (const value of [{}, null, { text: '' }, { text: '  ' }, { text: 5 }, { text: 'x'.repeat(4001) }]) assert.equal((await post(value)).status, 400);
  assert.equal((await request('/api/thoughts', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer capture-test-key' }, body: '{broken' })).status, 400);
  assert.equal((await post({ text: 'x'.repeat(33000) })).status, 413);
});

test('Blocks cross-origin writes and forged sessions', async () => {
  assert.equal((await post({ text: 'Intrusion' }, { Origin: 'https://another.example' })).status, 403);
  assert.equal((await request('/api/setup', { headers: { Cookie: 'loose_session=99999999999999.forged' } })).status, 401);
});

test('Admin session can read setup but cannot create notes without a capture key', async () => {
  const cookie = await login();
  const result = await request('/api/thoughts', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: 'https://notes.example' }, body: JSON.stringify({ text: 'From the browser' }) });
  assert.equal(result.status, 401);
  const setup = await (await request('/api/setup', { headers: { Cookie: cookie } })).json();
  assert.equal(setup.token, env.CAPTURE_TOKEN);
});

test('Login attempts are limited in the database', async () => {
  for (let i = 0; i < 10; i++) {
    const response = await request('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'wrong' }) });
    assert.equal(response.status, 401);
  }
  const blocked = await request('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'wrong' }) });
  assert.equal(blocked.status, 429);
  const row = await env.DB.prepare('SELECT attempts FROM login_attempts').first();
  assert.equal(row.attempts, 11);
});

test('Missing deployment secrets fail closed', async () => {
  const response = await worker.fetch(new Request('https://notes.example/api/thoughts'), { DB: env.DB });
  assert.equal(response.status, 503);
});
