import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 7700 + Math.floor(Math.random() * 150);
const FAKE = PORT + 160;
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-st-'));
let fake, server;
let reads = 0;
before(async () => {
  fake = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c));
    req.on('end', () => {
      reads++;
      const bet = { selection: 'Arsenal to win', event: 'Arsenal v Chelsea', sport: 'Football', bet_type: 'Single', parts: [{ type: 'single', odds: 2.1, selections: ['Arsenal to win'] }], odds: 2.1, stake_units: 1, status: 'pending' };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: JSON.stringify({ bets: [bet], confidence: 0.9 }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
    });
  });
  await new Promise((r) => fake.listen(FAKE, '127.0.0.1', r));
  server = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 's.db'), ADMIN_EMAILS: 'boss@example.com', JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development', ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: `http://127.0.0.1:${FAKE}` }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
});
after(() => { server?.kill(); fake?.close(); rmSync(dir, { recursive: true, force: true }); });
const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
const reg = async (n) => (await call('/api/auth/register', { method: 'POST', body: { email: `${n}@example.com`, username: n, password: 'correct-horse-9' } })).j;

test('only the owner can run the tip reader check, it asks to confirm, and it reports what it got wrong', async () => {
  const boss = await reg('boss'); const other = await reg('someone');
  assert.equal((await call('/api/admin/tip-selftest', { token: other.token })).s, 403);
  assert.equal((await call('/api/admin/tip-selftest', { method: 'POST', token: other.token, body: { confirm: true } })).s, 403);
  assert.equal((await call('/api/admin/tip-selftest', { method: 'POST', token: boss.token, body: {} })).s, 400, 'must confirm');
  assert.equal(reads, 0, 'nothing was read before confirming');
  const info = (await call('/api/admin/tip-selftest', { token: boss.token })).j;
  assert.equal(info.ai, true); assert.ok(info.cases >= 20);
  const r = await call('/api/admin/tip-selftest', { method: 'POST', token: boss.token, body: { confirm: true } });
  assert.equal(r.s, 200);
  assert.equal(r.j.total, info.cases); assert.equal(reads, info.cases, 'one AI read per sample');
  assert.ok(r.j.passed < r.j.total, 'a reader that answers the same thing to everything fails most samples');
  assert.ok(r.j.failures.length === r.j.total - r.j.passed);
  assert.ok(r.j.failures[0].problems.length > 0 && typeof r.j.failures[0].text === 'string');
  assert.equal((await call('/api/admin/tip-selftest', { method: 'POST', token: boss.token, body: { confirm: true } })).s, 429, 'not twice in a row');
});
