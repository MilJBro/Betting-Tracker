// Pro's "unlimited" scans have a generous monthly fair-use ceiling; free accounts and the owner are unaffected.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const PORT = 7100 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-fairuse-'));
const DB = join(dir, 'f.db');
let server, side, tok = {};
const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const month = () => new Date().toISOString().slice(0, 7);
before(async () => {
  server = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: DB, JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development', ADMIN_EMAILS: 'boss@example.com', PRO_SCAN_FAIR_USE: '3', ANTHROPIC_API_KEY: 'dummy-not-real' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  const reg = (email, username) => fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, username, password: 'correct-horse-9' }) }).then((r) => r.json());
  for (const n of ['pro', 'free', 'boss']) tok[n] = (await reg(n === 'boss' ? 'boss@example.com' : `${n}@example.com`, n)).token;
  side = new Database(DB);
  side.prepare("UPDATE users SET plan = 'pro' WHERE email = 'pro@example.com'").run();
});
after(() => { server?.kill(); side?.close(); rmSync(dir, { recursive: true, force: true }); });
const setUsed = (email, n) => side.prepare('UPDATE users SET scan_month = ?, scan_count = ? WHERE email = ?').run(month(), n, email);

test('a Pro account sees its fair-use allowance, and is stopped with a clear message (not an upgrade prompt) at the ceiling', async () => {
  setUsed('pro@example.com', 2);
  let e = (await call('/api/plan', { token: tok.pro })).body;
  assert.equal(e.pro, true); assert.equal(e.scans.unlimited, true);
  assert.deepEqual(e.scans.fairUse, { limit: 3, remaining: 1 });
  setUsed('pro@example.com', 3);
  e = (await call('/api/plan', { token: tok.pro })).body;
  assert.deepEqual(e.scans.fairUse, { limit: 3, remaining: 0 });
  const r = await call('/api/bets/scan', { method: 'POST', token: tok.pro, body: { image: 'AAAA', mediaType: 'image/png' } });
  assert.equal(r.status, 429);
  assert.equal(r.body.fairUse, true);
  assert.notEqual(r.body.upgrade, true, 'not told to upgrade, they already have Pro');
  assert.match(r.body.error, /fair-use limit of 3 scans/);
  assert.match(r.body.error, /resets on the 1st/);
});

test('below the ceiling a Pro scan is allowed through to the reader', async () => {
  setUsed('pro@example.com', 1);
  const r = await call('/api/bets/scan', { method: 'POST', token: tok.pro, body: { image: 'AAAA', mediaType: 'image/png' } });
  assert.notEqual(r.status, 429); assert.notEqual(r.status, 402);
});

test('free accounts still get the upgrade message at their own limit, and the owner has no ceiling', async () => {
  setUsed('free@example.com', 5);
  const f = await call('/api/bets/scan', { method: 'POST', token: tok.free, body: { image: 'AAAA', mediaType: 'image/png' } });
  assert.equal(f.status, 402); assert.equal(f.body.upgrade, true);
  setUsed('boss@example.com', 5000);
  const e = (await call('/api/plan', { token: tok.boss })).body;
  assert.equal(e.scans.fairUse, null);
  const o = await call('/api/bets/scan', { method: 'POST', token: tok.boss, body: { image: 'AAAA', mediaType: 'image/png' } });
  assert.notEqual(o.status, 429); assert.notEqual(o.status, 402);
});

test('the count resets when the month changes', async () => {
  side.prepare("UPDATE users SET scan_month = '2000-01', scan_count = 99 WHERE email = 'pro@example.com'").run();
  const e = (await call('/api/plan', { token: tok.pro })).body;
  assert.deepEqual(e.scans.fairUse, { limit: 3, remaining: 3 });
});
