// The free-account teaser of the Performance page: shows what's there, never the amounts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyticsPreview } from '../src/lib/stats.js';

test('preview keeps labels, bet counts and direction, and drops every amount', () => {
  const a = {
    bySport: [
      { sport: 'Football', bets: 12, profit: 80, roi: 20, staked: 400 },
      { sport: 'Tennis', bets: 5, profit: -20, roi: -10, staked: 200 },
      { sport: 'Darts', bets: 3, profit: 0, roi: 0, staked: 30 },
    ],
    byBookmaker: [{ bookmaker: 'Bet365', bets: 20, profit: 60, staked: 600 }], // one row only: not shown
    byTipster: [],
  };
  const p = analyticsPreview(a, 20);
  assert.equal(p.available, true);
  assert.equal(p.groups.length, 1);
  assert.deepEqual(p.groups[0].rows.map((r) => [r.label, r.bets, r.sign]), [['Football', 12, 'win'], ['Tennis', 5, 'loss'], ['Darts', 3, 'even']]);
  assert.equal(p.groups[0].rows[0].width, 100);
  assert.ok(p.groups[0].rows.every((r) => r.width >= 14 && r.width <= 100));
  const text = JSON.stringify(p);
  for (const secret of ['80', '"profit"', '"roi"', '"staked"', '400', '-20']) assert.ok(!text.includes(secret), `leaked ${secret}`);
  assert.equal(analyticsPreview(a, 2).available, false, 'needs a few settled bets first');
  assert.equal(analyticsPreview({ bySport: [], byBookmaker: [], byTipster: [] }, 50).available, false);
});

const PORT = 6100 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-preview-'));
let server, token;
const call = async (path, { method = 'GET', body } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
before(async () => {
  server = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 't.db'), JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  const reg = await fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'p@example.com', username: 'previewer', password: 'correct-horse-9' }) });
  token = (await reg.json()).token;
});
after(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('API: a free account gets the teaser (no amounts), and it needs sign-in', async () => {
  const none = await call('/api/bets/analytics/preview');
  assert.equal(none.status, 200);
  assert.equal(none.body.available, false);
  const add = (sport, status, stake, odds, payout) => call('/api/bets', { method: 'POST', body: { placed_at: '2026-12-01', sport, selection: 'x', odds, stake, status, payout } });
  await add('Football', 'won', 10, 3, 30); await add('Football', 'lost', 10, 2); await add('Tennis', 'lost', 10, 2); await add('Tennis', 'lost', 10, 2); await add('Darts', 'won', 10, 2, 20);
  const r = await call('/api/bets/analytics/preview');
  assert.equal(r.body.available, true);
  assert.deepEqual(r.body.groups[0].rows.map((x) => x.label).sort(), ['Darts', 'Football', 'Tennis']);
  assert.ok(!JSON.stringify(r.body).match(/profit|roi|staked/));
  token = null;
  assert.equal((await call('/api/bets/analytics/preview')).status, 401);
});
