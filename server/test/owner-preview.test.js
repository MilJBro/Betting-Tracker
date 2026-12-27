// The owner's "preview as a free user" switch: real free-plan behaviour on demand, and nobody else can use it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 6900 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-preview-'));
let server, owner, other;
const call = async (path, { method = 'GET', body, token = owner } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
before(async () => {
  server = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 'o.db'), JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development', ADMIN_EMAILS: 'boss@example.com' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  const reg = (email, username) => fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, username, password: 'correct-horse-9' }) }).then((r) => r.json());
  owner = (await reg('boss@example.com', 'boss')).token;
  other = (await reg('someone@example.com', 'someone')).token;
});
after(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('the owner is Pro; switching the preview on makes every Pro check treat them as free, and off puts Pro back', async () => {
  let e = (await call('/api/plan')).body;
  assert.equal(e.pro, true); assert.equal(e.preview, false); assert.equal(e.comped, true); assert.equal(e.scans.unlimited, true);

  e = (await call('/api/plan/preview', { method: 'POST', body: { free: true } })).body;
  assert.equal(e.pro, false); assert.equal(e.preview, true); assert.equal(e.scans.limit, 5); assert.equal(e.telegram.limit, 5);
  assert.equal((await call('/api/auth/me')).body.entitlements.preview, true, 'the app learns it from /me too');
  // the real free-plan limits now apply
  assert.equal((await call('/api/bets/analytics')).body.locked, true, 'Stats page locked');
  assert.equal((await call('/api/bets/import', { method: 'POST', body: { bets: [] } })).status, 402, 'CSV import locked');
  const t1 = await call('/api/trackers', { method: 'POST', body: { name: 'Second' } });
  const t2 = await call('/api/trackers', { method: 'POST', body: { name: 'Third' } });
  assert.ok(t1.status === 402 || t2.status === 402, 'a second tracker is refused on the free plan');
  // still the owner: admin pages are not affected
  assert.equal((await call('/api/admin/stats?days=7')).status, 200);

  e = (await call('/api/plan/preview', { method: 'POST', body: { free: false } })).body;
  assert.equal(e.pro, true); assert.equal(e.preview, false); assert.equal(e.scans.unlimited, true);
  assert.notEqual((await call('/api/bets/analytics')).body.locked, true);
});

test('nobody else can use the switch', async () => {
  assert.equal((await call('/api/plan/preview', { method: 'POST', token: other, body: { free: true } })).status, 403);
  assert.equal((await call('/api/plan/preview', { method: 'POST', token: null, body: { free: true } })).status, 401);
  const e = (await call('/api/plan', { token: other })).body;
  assert.equal(e.pro, false); assert.equal(e.preview, false);
});
