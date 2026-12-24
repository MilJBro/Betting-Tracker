// Guest accounts: try the app first, create the account later, nothing lost.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'betbooks-guests-'));
const DB = join(dir, 'g.db');
const PORT = 6500 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
let server;
const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
before(async () => {
  server = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: DB, JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development', ADMIN_EMAILS: 'owner@example.com' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
});
after(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('a guest can start and answer the questions, but cannot save a bet until they have an account', async () => {
  const g = await call('/api/auth/guest', { method: 'POST', body: {} });
  assert.equal(g.status, 201);
  assert.equal(g.body.user.isGuest, true);
  assert.match(g.body.user.email, /@guest\.invalid$/);
  const me = await call('/api/auth/me', { token: g.body.token });
  assert.equal(me.body.user.isGuest, true);
  assert.equal(me.body.entitlements.pro, false);
  assert.equal((await call('/api/settings', { token: g.body.token })).status, 200);
  assert.equal((await call('/api/trackers', { token: g.body.token })).body.trackers.length, 1);
  assert.equal((await call('/api/bets', { token: g.body.token })).status, 200, 'they can look');
  const bet = { placed_at: '2026-12-01', selection: 'Arsenal', odds: 2, stake: 10, status: 'pending', sport: 'Football' };
  const refused = await call('/api/bets', { method: 'POST', token: g.body.token, body: bet });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.needAccount, true);
  assert.equal((await call('/api/bets/import', { method: 'POST', token: g.body.token, body: { bets: [bet] } })).status, 403);
  assert.deepEqual((await call('/api/bets', { token: g.body.token })).body.bets, []);
});

test('guests are kept out of scans, billing, Telegram, notifications and sharing, but can view shared pages', async () => {
  const g = (await call('/api/auth/guest', { method: 'POST', body: {} })).body;
  for (const [method, path] of [['POST', '/api/bets/scan'], ['GET', '/api/billing/status'], ['POST', '/api/billing/checkout'], ['GET', '/api/telegram/status'], ['POST', '/api/push/subscribe'], ['GET', '/api/share/me'], ['POST', '/api/share/enable']]) {
    const r = await call(path, { method, token: g.token, body: method === 'POST' ? {} : undefined });
    assert.equal(r.status, 403, `${method} ${path}`);
    assert.equal(r.body.needAccount, true);
  }
  assert.equal((await call('/api/share/public/doesnotexist', { token: g.token })).status, 404, 'a shared page is open to everyone');
});

test('creating the account keeps the same user and settings, and then bets can be saved', async () => {
  const g = (await call('/api/auth/guest', { method: 'POST', body: {} })).body;
  await call('/api/settings', { method: 'PUT', token: g.token, body: { profile: { onboarded: true, sports: ['Tennis'] } } });
  assert.equal((await call('/api/auth/upgrade', { method: 'POST', token: g.token, body: { email: 'bad', password: 'longenough1' } })).status, 400);
  assert.equal((await call('/api/auth/upgrade', { method: 'POST', token: g.token, body: { email: 'new@example.com', password: 'short' } })).status, 400);
  const up = await call('/api/auth/upgrade', { method: 'POST', token: g.token, body: { email: ' New@Example.com ', password: 'correct-horse-9' } });
  assert.equal(up.status, 200);
  assert.equal(up.body.user.id, g.user.id);
  assert.equal(up.body.user.isGuest, false);
  assert.equal(up.body.user.email, 'new@example.com');
  assert.equal(up.body.user.username, 'New', 'name comes from the email when none is given');
  const settings = await call('/api/settings', { token: up.body.token });
  assert.deepEqual(settings.body.settings.profile.sports, ['Tennis'], 'their answers come with them');
  const bet = await call('/api/bets', { method: 'POST', token: up.body.token, body: { placed_at: '2026-12-02', selection: 'Spurs', odds: 3, stake: 5, status: 'won', payout: 15 } });
  assert.equal(bet.status, 201, 'now they can track bets');
  assert.equal((await call('/api/auth/me', { token: g.token })).status, 401, 'the guest session is replaced');
  const login = await call('/api/auth/login', { method: 'POST', body: { email: 'new@example.com', password: 'correct-horse-9' } });
  assert.equal(login.status, 200);
  assert.notEqual((await call('/api/telegram/status', { token: up.body.token })).status, 403);
  assert.equal((await call('/api/auth/upgrade', { method: 'POST', token: up.body.token, body: { email: 'x@example.com', password: 'correct-horse-9' } })).status, 400);
});

test('creating the account with an email that already has one is refused and the guest stays a guest', async () => {
  const reg = await call('/api/auth/register', { method: 'POST', body: { email: 'taken@example.com', username: 'taken', password: 'correct-horse-9' } });
  assert.equal(reg.status, 201);
  const g = (await call('/api/auth/guest', { method: 'POST', body: {} })).body;
  const r = await call('/api/auth/upgrade', { method: 'POST', token: g.token, body: { email: 'taken@example.com', password: 'correct-horse-9' } });
  assert.equal(r.status, 409);
  assert.equal((await call('/api/auth/me', { token: g.token })).body.user.isGuest, true);
});

test('Insights count real accounts only, and show how many guests joined', async () => {
  const reg = await call('/api/auth/register', { method: 'POST', body: { email: 'owner@example.com', username: 'owner', password: 'correct-horse-9' } });
  const t = reg.body.token;
  const o = await call('/api/admin/stats?days=7', { token: t });
  assert.equal(o.status, 200, JSON.stringify(o.body).slice(0, 200));
  const members = await call('/api/admin/stats?days=7', { token: t });
  // Several guests exist by now, but only real accounts count as users/signups.
  assert.ok(members.body.range.guestsStarted >= 4);
  assert.ok(members.body.range.guestsJoined >= 1);
  assert.ok(members.body.range.guestsStarted > members.body.range.signups - 3);
  assert.ok(members.body.totals.users <= members.body.range.signups + 5);
  assert.equal(members.body.totals.users, 3, 'new@, taken@ and owner@ are the only real accounts');
});
