// Free bets and boosts: the API, the "days left" maths and the about-to-expire reminder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'betbooks-offers-'));
process.env.DB_PATH = join(dir, 'lib.db');
process.env.JWT_SECRET = 'test-secret-not-real-0123456789';
process.env.TELEGRAM_QUIET_HOURS = '22-8';
process.env.TELEGRAM_TZ = 'Europe/London';
const { db } = await import('../src/lib/db.js');
const { daysLeft, ukToday, shapeOffer, summarise, remindExpiringOffers } = await import('../src/lib/offers.js');
const { setPushSender } = await import('../src/lib/push.js');

const NOON = Date.parse('2026-12-14T12:00:00Z'); // a normal daytime hour in the UK
const plus = (n) => new Date(NOON + n * 86400000).toISOString().slice(0, 10);

test('days left counts UK calendar days', () => {
  assert.equal(ukToday(NOON), '2026-12-14');
  assert.equal(daysLeft('2026-12-14', NOON), 0);
  assert.equal(daysLeft('2026-12-15', NOON), 1);
  assert.equal(daysLeft('2026-12-13', NOON), -1);
  assert.equal(daysLeft(null, NOON), null);
  // 23:30 UTC on 14 July is already the 15th in the UK (summer time)
  assert.equal(ukToday(Date.parse('2026-07-14T23:30:00Z')), '2026-07-15');
  assert.equal(daysLeft('2026-07-15', Date.parse('2026-07-14T23:30:00Z')), 0);
});

test('expired and used offers are marked and left out of the totals', () => {
  const row = (o) => ({ id: 'x', kind: 'free_bet', amount: 10, status: 'active', created_at: 'now', ...o });
  const offers = [
    shapeOffer(row({ expires_on: plus(0) }), NOON),            // runs out today
    shapeOffer(row({ expires_on: plus(5), amount: 5.5 }), NOON),
    shapeOffer(row({ expires_on: plus(-1) }), NOON),           // expired
    shapeOffer(row({ expires_on: plus(1), status: 'used' }), NOON),
    shapeOffer(row({ kind: 'boost', amount: null, boost_pct: 50, expires_on: null }), NOON),
  ];
  assert.deepEqual(offers.map((o) => o.expired), [false, false, true, false, false]);
  const s = summarise(offers);
  assert.equal(s.activeCount, 3);
  assert.equal(s.freeBetTotal, 15.5);
  assert.equal(s.expiringSoon, 1);
});

test('reminder: one push per person for offers that run out today or tomorrow, once only', async () => {
  const sent = [];
  setPushSender(async (s, payload) => { sent.push({ endpoint: s.endpoint, ...JSON.parse(payload) }); });
  const iso = new Date(NOON).toISOString();
  const user = (id) => db.prepare('INSERT INTO users (id, email, username, password, created_at) VALUES (?, ?, ?, ?, ?)').run(id, `${id}@example.com`, id, 'x', iso);
  const sub = (id, uid, reminders = 1) => db.prepare('INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, reminders, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, uid, `https://push.example/${id}`, 'p', 'a', reminders, 1);
  const offer = (id, uid, o) => db.prepare(
    `INSERT INTO offers (id, user_id, kind, bookmaker, amount, boost_pct, note, expires_on, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '', ?, 'active', ?, ?)`
  ).run(id, uid, o.kind || 'free_bet', o.bookmaker || '', o.amount ?? null, o.boost ?? null, o.expires, iso, iso);
  user('a'); user('b'); user('c');
  sub('sa', 'a'); sub('sb', 'b', 0); // b has reminders off, c has no device
  offer('1', 'a', { bookmaker: 'Bet365', amount: 10, expires: plus(0) });
  offer('2', 'a', { bookmaker: 'Paddy Power', kind: 'boost', boost: 25, expires: plus(1) });
  offer('3', 'a', { bookmaker: 'Sky Bet', amount: 5, expires: plus(6) });  // plenty of time
  offer('4', 'a', { bookmaker: 'Betfred', amount: 5, expires: plus(-1) }); // already gone
  offer('5', 'b', { bookmaker: 'Bet365', amount: 10, expires: plus(0) });
  offer('6', 'c', { bookmaker: 'Bet365', amount: 10, expires: plus(0) });

  assert.equal(await remindExpiringOffers(Date.parse('2026-12-14T03:00:00Z')), 0, 'not in the night');
  assert.equal(await remindExpiringOffers(NOON), 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].endpoint, 'https://push.example/sa');
  assert.match(sent[0].body, /Bet365 £10 free bet runs out today, and 1 more soon/);
  assert.equal(sent[0].url, '/offers');
  assert.equal(await remindExpiringOffers(NOON + 3600_000), 0, 'never twice');
  const flagged = db.prepare("SELECT id FROM offers WHERE reminded_at IS NOT NULL ORDER BY id").all().map((r) => r.id);
  assert.deepEqual(flagged, ['1', '2']);
});

// --- over HTTP ---
const PORT = 5800 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
let server, token, token2;
const call = async (path, { method = 'GET', body, tok = token } = {}) => {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
before(async () => {
  server = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 'api.db'), JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  const reg = (email, username) => fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, username, password: 'correct-horse-9' }) }).then((r) => r.json());
  token = (await reg('o1@example.com', 'offeruser')).token;
  token2 = (await reg('o2@example.com', 'otheruser')).token;
});
after(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('API: add, list, edit, mark used, delete, and keep people apart', async () => {
  assert.equal((await call('/api/offers', { tok: null })).status, 401);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const tomorrow = new Date(Date.parse(today + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);

  const fb = await call('/api/offers', { method: 'POST', body: { kind: 'free_bet', bookmaker: ' Bet365 ', amount: '10', expiresOn: tomorrow } });
  assert.equal(fb.status, 201);
  assert.equal(fb.body.offer.bookmaker, 'Bet365');
  assert.equal(fb.body.offer.amount, 10);
  assert.equal(fb.body.offer.daysLeft, 1);
  const boost = await call('/api/offers', { method: 'POST', body: { kind: 'boost', bookmaker: 'Paddy Power', boostPct: 25 } });
  assert.equal(boost.status, 201);
  assert.equal(boost.body.offer.expiresOn, null);
  assert.equal(boost.body.offer.daysLeft, null);

  const list = await call('/api/offers');
  assert.equal(list.body.offers.length, 2);
  assert.equal(list.body.summary.activeCount, 2);
  assert.equal(list.body.summary.freeBetTotal, 10);
  assert.equal(list.body.summary.expiringSoon, 1);

  // bad input
  for (const bad of [
    { kind: 'nonsense' }, { kind: 'free_bet', amount: 0 }, { kind: 'free_bet', amount: 'abc' },
    { kind: 'boost', boostPct: -5 }, { kind: 'other' }, { kind: 'free_bet', amount: 5, expiresOn: '2026-02-31' },
  ]) assert.equal((await call('/api/offers', { method: 'POST', body: bad })).status, 400, JSON.stringify(bad));

  // edit and use
  const id = fb.body.offer.id;
  const edited = await call('/api/offers/' + id, { method: 'PUT', body: { amount: 12.5, expiresOn: today } });
  assert.equal(edited.body.offer.amount, 12.5);
  assert.equal(edited.body.offer.daysLeft, 0);
  const used = await call('/api/offers/' + id, { method: 'PUT', body: { status: 'used' } });
  assert.equal(used.body.offer.status, 'used');
  assert.ok(used.body.offer.usedAt);
  assert.equal((await call('/api/offers')).body.summary.freeBetTotal, 0);
  const back = await call('/api/offers/' + id, { method: 'PUT', body: { status: 'active' } });
  assert.equal(back.body.offer.usedAt, null);
  assert.equal((await call('/api/offers/' + id, { method: 'PUT', body: { status: 'weird' } })).status, 400);

  // somebody else can't see or touch them
  assert.equal((await call('/api/offers', { tok: token2 })).body.offers.length, 0);
  assert.equal((await call('/api/offers/' + id, { method: 'PUT', tok: token2, body: { status: 'used' } })).status, 404);
  assert.equal((await call('/api/offers/' + id, { method: 'DELETE', tok: token2 })).status, 404);

  assert.equal((await call('/api/offers/' + id, { method: 'DELETE' })).status, 200);
  assert.equal((await call('/api/offers')).body.offers.length, 1);
  assert.equal((await call('/api/offers/' + id, { method: 'DELETE' })).status, 404);
});
