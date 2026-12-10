// Push notifications: subscribing, the daily "settle your bets" nudge, cleanup of dead devices.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'betbooks-push-'));
process.env.DB_PATH = join(dir, 'lib.db');
process.env.JWT_SECRET = 'test-secret-not-real-0123456789';
process.env.TELEGRAM_QUIET_HOURS = '22-8';
process.env.TELEGRAM_TZ = 'Europe/London';
const { db } = await import('../src/lib/db.js');
const { pushToUser, remindOpenBets, setPushSender, vapidPublicKey } = await import('../src/lib/push.js');

const iso = (ms) => new Date(ms).toISOString();
function user(id) {
  db.prepare('INSERT INTO users (id, email, username, password, created_at) VALUES (?, ?, ?, ?, ?)').run(id, `${id}@example.com`, id, 'x', iso(Date.now()));
}
function sub(id, userId, endpoint) {
  db.prepare('INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, reminders, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)')
    .run(id, userId, endpoint, 'p', 'a', Date.now());
}
function bet(id, userId, createdMs, status = 'pending') {
  db.prepare("INSERT INTO bets (id, user_id, placed_at, selection, odds, stake, status, created_at, updated_at) VALUES (?, ?, ?, 'S', 2, 10, ?, ?, ?)")
    .run(id, userId, iso(createdMs).slice(0, 10), status, iso(createdMs), iso(createdMs));
}
const NOON = Date.parse('2026-12-09T12:00:00Z'); // a normal daytime hour in the UK

test('a VAPID key pair is made automatically and is stable', () => {
  assert.ok(vapidPublicKey && vapidPublicKey.length > 60);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM app_kv WHERE key LIKE 'vapid_%'").get().n, 2);
});

test('the open-bets nudge: once a day, only for bets open a while, not overnight', async () => {
  const sent = [];
  setPushSender(async (s, payload) => { sent.push({ endpoint: s.endpoint, ...JSON.parse(payload) }); });
  user('u1'); user('u2'); user('u3');
  sub('s1', 'u1', 'https://push.example/1'); sub('s2', 'u2', 'https://push.example/2'); sub('s3', 'u3', 'https://push.example/3');
  bet('b1', 'u1', NOON - 20 * 3600_000);          // open 20h  -> nudge
  bet('b1b', 'u1', NOON - 30 * 3600_000);
  bet('b2', 'u2', NOON - 1 * 3600_000);           // just placed -> nothing yet
  bet('b3', 'u3', NOON - 40 * 3600_000, 'won');   // already settled -> nothing

  assert.equal(await remindOpenBets(Date.parse('2026-12-09T03:00:00Z')), 0, 'quiet hours: nothing sent');
  assert.equal(await remindOpenBets(NOON), 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].endpoint, 'https://push.example/1');
  assert.match(sent[0].body, /2 bets/);
  assert.equal(sent[0].url, '/bets');

  assert.equal(await remindOpenBets(NOON + 3600_000), 0, 'not again within the day');
  assert.equal(await remindOpenBets(NOON + 23 * 3600_000), 2, 'tomorrow: u1 again, and u2’s bet has now been open a while too');
});

test('a device that has gone away is removed', async () => {
  setPushSender(async () => { const e = new Error('gone'); e.statusCode = 410; throw e; });
  user('u4'); sub('s4', 'u4', 'https://push.example/4');
  assert.equal(await pushToUser('u4', { title: 't', body: 'b' }), 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM push_subscriptions WHERE user_id = 'u4'").get().n, 0);
});

// ---- the HTTP routes ----
const PORT = 7200 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
let server;
const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
before(async () => {
  server = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 'srv.db'), NODE_ENV: 'development' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
});
after(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('subscribe, status and unsubscribe over HTTP', async () => {
  assert.equal((await call('/api/push/key')).s, 401, 'sign-in required');
  const me = (await call('/api/auth/register', { method: 'POST', body: { email: 'p@example.com', username: 'pushy', password: 'correct-horse-9' } })).j;
  const key = (await call('/api/push/key', { token: me.token })).j.key;
  assert.ok(key && key.length > 60);

  const subscription = { endpoint: 'https://push.example/device1', keys: { p256dh: 'BPublicKey', auth: 'authsecret' } };
  assert.equal((await call('/api/push/subscribe', { method: 'POST', token: me.token, body: { subscription: { endpoint: 'http://insecure', keys: {} } } })).s, 400);
  assert.equal((await call('/api/push/subscribe', { method: 'POST', token: me.token, body: { subscription } })).s, 200);
  assert.equal((await call('/api/push/subscribe', { method: 'POST', token: me.token, body: { subscription } })).s, 200, 'subscribing twice is fine');
  const st = (await call('/api/push/status?endpoint=' + encodeURIComponent(subscription.endpoint), { token: me.token })).j;
  assert.equal(st.subscribed, true);

  const other = (await call('/api/auth/register', { method: 'POST', body: { email: 'q@example.com', username: 'other', password: 'correct-horse-9' } })).j;
  assert.equal((await call('/api/push/status?endpoint=' + encodeURIComponent(subscription.endpoint), { token: other.token })).j.subscribed, false, 'one person never sees another’s device');
  assert.equal((await call('/api/push/test', { method: 'POST', token: other.token })).s, 409, 'no device, no test');

  await call('/api/push/unsubscribe', { method: 'POST', token: me.token, body: { endpoint: subscription.endpoint } });
  assert.equal((await call('/api/push/status?endpoint=' + encodeURIComponent(subscription.endpoint), { token: me.token })).j.subscribed, false);
});
