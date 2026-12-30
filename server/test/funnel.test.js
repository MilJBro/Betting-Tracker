// The Insights sign-up funnel: each step only counts people who passed the one before, owner accounts are left out,
// and the sign-up screen beacon keeps only tidy names.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const PORT = 6200 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-funnel-'));
const dbPath = join(dir, 'f.db');
let server, owner;

const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
const reg = async (n) => (await call('/api/auth/register', { method: 'POST', body: { email: `${n}@example.com`, username: n, password: 'correct-horse-9' } })).j;
const bet = (token) => call('/api/bets', { method: 'POST', token, body: { placedAt: new Date().toISOString().slice(0, 10), sport: 'Football', event: 'A v B', selection: 'A', betType: 'Single', stake: 10, odds: 2, status: 'pending' } });

before(async () => {
  server = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: dbPath, ADMIN_EMAILS: 'owner@example.com', JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  owner = (await reg('owner')).token;
  await bet(owner); // owner activity must never show in the funnel
  // 2 guests who never joined, 1 guest who joined, 3 direct sign-ups: 6 people started
  for (let i = 0; i < 2; i++) await call('/api/auth/guest', { method: 'POST', body: {} });
  const g = (await call('/api/auth/guest', { method: 'POST', body: {} })).j;
  await call('/api/auth/upgrade', { method: 'POST', token: g.token, body: { email: 'joined@example.com', password: 'correct-horse-9' } });
  const a = (await reg('alice')).token, b = (await reg('bob')).token; await reg('carol');
  // alice logs 5 bets, bob 1, carol none, the guest who joined none
  for (let i = 0; i < 5; i++) await bet(a);
  await bet(b);
});
after(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('the funnel counts each step once, nested, without the owner', async () => {
  const f = (await call('/api/admin/stats?days=30&tz=0', { token: owner })).j.funnel;
  assert.equal(f.started, 6);   // 3 guests + alice, bob, carol (not the owner)
  assert.equal(f.accounts, 4);  // the joined guest + 3 direct sign-ups
  assert.equal(f.firstBet, 2);  // alice, bob
  assert.equal(f.fiveBets, 1);  // alice
  assert.equal(f.telegram, 0);
  assert.equal(f.pro, 0);
  assert.equal(f.cameBackOf, 0, 'nobody is a day old yet, so nobody is asked to have come back');
});

test('someone who signed up two days ago and was seen again counts as having come back', async () => {
  const db = new Database(dbPath);
  const two = new Date(Date.now() - 2 * 86400000).toISOString();
  db.prepare("UPDATE users SET created_at = ? WHERE email = 'alice@example.com'").run(two);
  const id = db.prepare("SELECT id FROM users WHERE email = 'alice@example.com'").get().id;
  db.prepare('INSERT INTO analytics_events (ts, session_id, user_id, path, kind) VALUES (?, ?, ?, ?, ?)').run(Date.now(), 'sess-a', id, '/bets', 'view');
  db.close();
  const f = (await call('/api/admin/stats?days=30&tz=0', { token: owner })).j.funnel;
  assert.equal(f.cameBackOf, 1);
  assert.equal(f.cameBack, 1);
});

test('sign-up screens: tidy names are counted per browser, anything else is dropped', async () => {
  for (const sid of ['s1', 's2']) await call('/api/track', { method: 'POST', body: { sid, path: '/onboarding/q-1', kind: 'step' } });
  await call('/api/track', { method: 'POST', body: { sid: 's1', path: '/onboarding/q-1', kind: 'step' } }); // same browser again
  await call('/api/track', { method: 'POST', body: { sid: 's1', path: '/onboarding/q-2', kind: 'step' } });
  await call('/api/track', { method: 'POST', body: { sid: 's1', path: '/prompt/track', kind: 'step' } });
  await call('/api/track', { method: 'POST', body: { sid: 's1', path: '/admin/<script>', kind: 'step' } });
  await call('/api/track', { method: 'POST', body: { sid: 's1', path: '/', kind: 'step' } });
  const f = (await call('/api/admin/stats?days=30&tz=0', { token: owner })).j;
  const by = Object.fromEntries(f.funnel.steps.map((r) => [r.path, r.n]));
  assert.deepEqual(by, { '/onboarding/q-1': 2, '/onboarding/q-2': 1, '/prompt/track': 1 });
  // and these never leak into the page lists or view counts
  assert.equal(f.topPages.some((p) => p.path.startsWith('/onboarding') || p.path.startsWith('/prompt')), false);
  assert.equal(f.range.views, 1, 'only alice\'s real page view');
});

test('per-source rows carry visitors and what those people went on to do', async () => {
  const db = new Database(dbPath);
  db.prepare("UPDATE users SET signup_source = 'x-numbers' WHERE email IN ('alice@example.com','bob@example.com')").run();
  for (const sid of ['v1', 'v2', 'v3']) db.prepare("INSERT INTO analytics_events (ts, session_id, user_id, path, kind, source) VALUES (?, ?, NULL, '/', 'view', 'x-numbers')").run(Date.now(), sid);
  db.close();
  const f = (await call('/api/admin/stats?days=30&tz=0', { token: owner })).j.funnel;
  const x = f.bySource.find((r) => r.source === 'x-numbers');
  assert.deepEqual({ visitors: x.visitors, started: x.started, accounts: x.accounts, firstBet: x.firstBet }, { visitors: 3, started: 2, accounts: 2, firstBet: 2 });
});
