// The racing section: the stand-in feed behaves like a real day of racing, the service caches and falls back
// safely, and the API only serves signed-in people today's and tomorrow's card.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeProvider as p } from '../src/lib/racing/fakeProvider.js';
import { ukDate, addDays, ukClockToMs } from '../src/lib/racing/time.js';
import { setProvider, getCard, getRace, resolveDay } from '../src/lib/racing/service.js';

const DATE = '2026-12-13';
const at = (hhmm) => ukClockToMs(DATE, hhmm);

test('UK clock times convert correctly in winter and summer', () => {
  assert.equal(new Date(ukClockToMs('2026-12-13', '14:30')).toISOString(), '2026-12-13T14:30:00.000Z');
  assert.equal(new Date(ukClockToMs('2026-07-01', '14:30')).toISOString(), '2026-07-01T13:30:00.000Z');
  assert.equal(ukDate(Date.parse('2026-07-01T23:30:00Z')), '2026-07-02'); // 00:30 in the UK already
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('a day is the same every time you ask, and has a sensible shape', async () => {
  const a = await p.getDay(DATE, at('09:00'));
  const b = await p.getDay(DATE, at('09:00'));
  assert.deepEqual(a, b);
  assert.ok(a.meetings.length >= 5 && a.meetings.length <= 7);
  for (const m of a.meetings) {
    assert.ok(m.races.length >= 5 && m.races.length <= 8);
    const times = m.races.map((r) => r.time);
    assert.deepEqual([...times].sort(), times, 'races run in time order');
    assert.equal(new Set(m.races.map((r) => r.id)).size, m.races.length, 'ids are unique');
  }
  assert.notDeepEqual(a.meetings.map((m) => m.course), (await p.getDay('2026-12-14', at('09:00'))).meetings.map((m) => m.course));
});

test('before the off a race has prices that move; after it they freeze and a result appears', async () => {
  const day = await p.getDay(DATE, at('09:00'));
  const open = day.meetings.find((m) => m.status === 'ok');
  const rc = open.races[1];
  const off = Date.parse(rc.off);

  const early = await p.getRace(rc.id, off - 90 * 60_000);
  assert.equal(early.status, 'scheduled');
  const live = early.runnerList.filter((r) => r.status === 'runner');
  assert.ok(live.length >= 4);
  assert.ok(live.every((r) => r.odds >= 1.2 && r.position == null));
  // Overround: the implied probabilities add up to more than 100%.
  const book = live.reduce((s, r) => s + 1 / r.odds, 0);
  assert.ok(book > 1.0 && book < 1.4, `book ${book}`);

  // Over the last hour some prices change and the arrows say which way.
  let moved = 0, ins = 0, outs = 0;
  for (let m = 60; m >= 2; m -= 2) {
    const r = await p.getRace(rc.id, off - m * 60_000);
    for (const x of r.runnerList) if (x.status === 'runner' && x.move !== 'flat') { moved++; if (x.move === 'in') { ins++; assert.ok(x.prev > x.odds); } else { outs++; assert.ok(x.prev < x.odds); } }
  }
  assert.ok(moved > 10 && ins > 0 && outs > 0, `moves ${moved}/${ins}/${outs}`);

  const justOff = await p.getRace(rc.id, off + 30_000);
  assert.equal(justOff.status, 'off');
  assert.ok(justOff.runnerList.every((r) => r.move === 'flat'));

  const done = await p.getRace(rc.id, off + 10 * 60_000);
  assert.equal(done.status, 'result');
  assert.equal(done.result.length, 4);
  assert.deepEqual(done.result.map((x) => x.position), [1, 2, 3, 4]);
  // The result never changes once it's in, and starting prices are the prices at the off.
  const later = await p.getRace(rc.id, off + 5 * 3600_000);
  assert.deepEqual(later.result, done.result);
  const atOff = await p.getRace(rc.id, off - 1000);
  for (const x of done.result) assert.equal(x.sp, atOff.runnerList.find((r) => r.number === x.number).odds);
  // Non-runners can't win.
  const nr = done.runnerList.filter((r) => r.status === 'non-runner').map((r) => r.number);
  for (const x of done.result) assert.ok(!nr.includes(x.number));
});

test('non-runners are announced over time and the field shrinks, never below 4', async () => {
  let found = null;
  outer: for (const d of ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']) {
    const day = await p.getDay(d, ukClockToMs(d, '06:00'));
    for (const m of day.meetings) for (const r of m.races) {
      const end = await p.getRace(r.id, Date.parse(r.off) - 1000);
      assert.ok(end.runners >= 4, 'at least four runners');
      if (end.nonRunners > 0) { found = { r, end }; break outer; }
    }
  }
  assert.ok(found, 'a non-runner turned up somewhere in five days');
  const early = await p.getRace(found.r.id, Date.parse(found.r.off) - 40 * 3600_000);
  assert.ok(early.nonRunners < found.end.nonRunners || early.runners > found.end.runners);
  const struck = found.end.runnerList.filter((x) => x.status === 'non-runner');
  assert.ok(struck.length > 0 && struck.every((x) => x.odds == null));
  // Non-runners sort to the bottom.
  const idx = found.end.runnerList.findIndex((x) => x.status === 'non-runner');
  assert.ok(found.end.runnerList.slice(idx).every((x) => x.status === 'non-runner'));
});

test('some days lose races to abandonment, and every race after the first lost one goes too', async () => {
  let seen = 0;
  for (let i = 0; i < 40 && !seen; i++) {
    const d = addDays('2026-11-01', i);
    const day = await p.getDay(d, ukClockToMs(d, '23:00'));
    for (const m of day.meetings) {
      const flags = m.races.map((r) => r.status === 'abandoned');
      if (!flags.some(Boolean)) { assert.equal(m.status, 'ok'); continue; }
      seen++;
      const first = flags.indexOf(true);
      assert.ok(flags.slice(first).every(Boolean));
      assert.ok(m.note.length > 0);
      assert.equal(m.status, first === 0 ? 'abandoned' : 'partly');
      const lost = m.races[first];
      assert.equal(lost.favourite, null);
      assert.equal(lost.ew, null);
      // It was still on the card earlier in the day if it was lost part-way.
      if (first > 0) {
        const before = await p.getDay(d, Date.parse(m.races[first - 1].off) - 60_000);
        assert.equal(before.meetings.find((x) => x.id === m.id).races[first].status, 'scheduled');
      }
    }
  }
  assert.ok(seen > 0, 'an abandonment turned up in 40 days');
});

test('each-way terms follow the number of runners', async () => {
  const day = await p.getDay(DATE, at('09:00'));
  for (const m of day.meetings) for (const r of m.races) {
    if (r.status === 'abandoned') continue;
    if (r.runners < 5) assert.equal(r.ew, null);
    else if (r.runners <= 7) assert.deepEqual(r.ew, { places: 2, fraction: '1/4' });
    else assert.ok(r.ew.places >= 3);
  }
});

test('prices come off the usual bookmaker ladder', async () => {
  const day = await p.getDay(DATE, at('11:00'));
  const r = await p.getRace(day.meetings[0].races[0].id, at('11:00'));
  for (const x of r.runnerList) if (x.odds) {
    const f = x.odds - 1;
    const frac = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 13, 15, 20, 40, 85].some((d) => Math.abs(f * d - Math.round(f * d)) < 1e-9);
    assert.ok(frac, `odds ${x.odds} should be a clean fraction`);
  }
});

test('the service caches, shares one fetch, and serves the last copy (marked stale) if the supplier fails', async () => {
  let calls = 0, fail = false;
  const flaky = {
    name: 'flaky', demo: false,
    async getDay(date, now) { calls++; if (fail) throw new Error('supplier down'); return p.getDay(date, now); },
    async getRace(id, now) { calls++; if (fail) throw new Error('supplier down'); return p.getRace(id, now); },
  };
  setProvider(flaky);
  const now = Date.parse(DATE + 'T10:00:00Z');
  const [a, b, c] = await Promise.all([getCard(DATE, now), getCard(DATE, now), getCard(DATE, now)]);
  assert.equal(calls, 1, 'three people asking at once cost one fetch');
  assert.equal(a.demo, false);
  assert.equal(a.stale, false);
  await getCard(DATE, now + 5_000);
  assert.equal(calls, 1, 'a few seconds later is still the cached copy');
  fail = true;
  const s = await getCard(DATE, now + 60_000);
  assert.equal(s.stale, true);
  assert.deepEqual(s.meetings, a.meetings);
  assert.equal(s.updatedAt, a.updatedAt);
  await assert.rejects(() => getCard('2026-12-14', now + 60_000), /supplier down/); // nothing cached for that day
  setProvider(null);
});

test('only today and tomorrow can be asked for', () => {
  const now = Date.parse('2026-12-13T10:00:00Z');
  assert.equal(resolveDay(undefined, now), '2026-12-13');
  assert.equal(resolveDay('today', now), '2026-12-13');
  assert.equal(resolveDay('tomorrow', now), '2026-12-14');
  assert.equal(resolveDay('2026-12-14', now), '2026-12-14');
  assert.equal(resolveDay('2026-12-20', now), null);
  assert.equal(resolveDay('2026-12-12', now), null);
  assert.equal(resolveDay('nonsense', now), null);
});

// --- over HTTP ---
const PORT = 5300 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-racing-'));
let server, token;
const call = async (path, { auth = true } = {}) => {
  const r = await fetch(BASE + path, { headers: auth && token ? { authorization: `Bearer ${token}` } : {} });
  return { status: r.status, cache: r.headers.get('cache-control'), body: await r.json() };
};
before(async () => {
  server = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 't.db'), JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  const reg = await fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'r@example.com', username: 'racer', password: 'correct-horse-9' }) });
  token = (await reg.json()).token;
});
after(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('API: needs sign-in; serves the card and a race; rejects bad input', async () => {
  assert.equal((await call('/api/racing/card', { auth: false })).status, 401);
  const card = await call('/api/racing/card?day=today');
  assert.equal(card.status, 200);
  assert.equal(card.cache, 'no-store');
  assert.equal(card.body.demo, true);
  assert.equal(card.body.stale, false);
  assert.ok(card.body.meetings.length > 0);
  assert.equal(card.body.date, ukDate());
  const tomorrow = await call('/api/racing/card?day=tomorrow');
  assert.equal(tomorrow.body.date, addDays(ukDate(), 1));
  assert.equal((await call('/api/racing/card?day=2020-01-01')).status, 400);

  const open = card.body.meetings.flatMap((m) => m.races).find((r) => r.status !== 'abandoned');
  const race = await call('/api/racing/race/' + encodeURIComponent(open.id));
  assert.equal(race.status, 200);
  assert.equal(race.body.id, open.id);
  assert.ok(race.body.runnerList.length >= 5);

  assert.equal((await call('/api/racing/race/nonsense')).status, 400);
  assert.equal((await call('/api/racing/race/' + ukDate() + '~nowhere~1200')).status, 404);
  assert.equal((await call('/api/racing/race/2020-01-01~ascot~1400')).status, 404); // outside the window
});
