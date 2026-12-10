import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 7860 + Math.floor(Math.random() * 100);
const FAKE = PORT + 160;
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-stc-'));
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

test('the owner can aim the check: pick a category, how many, and which kinds of bet', async () => {
  const boss = await reg('boss'); const other = await reg('someone');
  const info = (await call('/api/admin/tip-selftest', { token: boss.token })).j;
  assert.ok(info.categories.some((c) => c.key === 'horse') && info.categories.some((c) => c.key === 'football'));
  assert.ok(info.categories.find((c) => c.key === 'football').types.some((t) => t.key === 'builder'));
  assert.ok(info.max >= 20);
  // someone else can't
  assert.equal((await call('/api/admin/tip-selftest', { method: 'POST', token: other.token, body: { confirm: true, category: 'horse', count: 5 } })).s, 403);
  // a bad request reads nothing and doesn't start the cool-down
  assert.equal((await call('/api/admin/tip-selftest', { method: 'POST', token: boss.token, body: { confirm: true, category: 'football', types: ['nope'] } })).s, 400);
  assert.equal(reads, 0);
  const r = await call('/api/admin/tip-selftest', { method: 'POST', token: boss.token, body: { confirm: true, category: 'football', count: 12, types: ['acca', 'builder'], seed: 777 } });
  assert.equal(r.s, 200);
  assert.equal(r.j.total, 12); assert.equal(reads, 12, 'one AI read per sample asked for');
  assert.equal(r.j.seed, 777, 'the seed comes back so the same samples can be re-run');
  assert.equal(r.j.category, 'football');
  assert.equal(r.j.results.length, 12, 'every sample is reported');
  assert.ok(r.j.results.every((x) => typeof x.text === 'string' && Array.isArray(x.problems)));
  // ...and those reads are counted on the Insights page (by where they came from), with tokens
  const stats = (await call('/api/admin/stats?days=30', { token: boss.token })).j;
  assert.equal(stats.aiReads.month, 12);
  assert.equal(stats.aiReads.today, 12);
  assert.equal(stats.aiReads.bySource.selftest, 12);
  assert.equal(stats.aiReads.tokensIn, 12); assert.equal(stats.aiReads.tokensOut, 12);
  assert.equal(stats.aiReads.daily.length, 30);
  assert.equal(stats.aiReads.daily[29].v, 12, 'today is the last bar');
});

