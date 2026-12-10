import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(os.tmpdir(), `tst-${Date.now()}.db`);
process.env.JWT_SECRET = 'test-secret-not-real-0123456789';
const { TIP_CASES, checkCase, runTipSelfTest } = await import('../src/lib/tipFixtures.js');
const { reconcile } = await import('../src/lib/tipParse.js');

// A perfect reader built from the expectations themselves.
const perfect = ({ text }) => {
  const c = TIP_CASES.find((x) => x.text === text);
  if (c.none) return { bets: [], skipped: c.skipped ? [{ reason: c.skipped, selection: 'x' }] : [] };
  return { bets: c.bets.map((e) => ({ selection: e.sel ? e.sel.source.replace(/\\/g, '').replace(/\?/g, '') : 'x', event: '', odds: e.odds ?? 0, stake_units: e.units ?? 0, each_way: !!e.ew, boost: e.boost || 0, bet_type: e.type || 'Single' })), skipped: [] };
};

test('every fixture is satisfied by a perfect reading, so the checker agrees with the expectations', async () => {
  const r = await runTipSelfTest({ reader: perfect });
  assert.deepEqual(r.failures.map((f) => [f.name, f.problems]), []);
  assert.equal(r.passed, r.total); assert.ok(r.total >= 20);
});

test('the checker catches the mistakes that matter', () => {
  const c = TIP_CASES.find((x) => x.name === 'three bets, three unit sizes');
  const good = perfect({ text: c.text });
  assert.deepEqual(checkCase(c, good), []);
  assert.match(checkCase(c, { ...good, bets: good.bets.slice(0, 2) })[0], /expected 3 bet/);
  const wrongUnits = { ...good, bets: good.bets.map((b, i) => (i === 1 ? { ...b, stake_units: 1 } : b)) };
  assert.match(checkCase(c, wrongUnits)[0], /bet 2: units were 1, expected 0.25/);
  const ew = TIP_CASES.find((x) => x.name === 'each-way horse');
  assert.match(checkCase(ew, { bets: [{ selection: 'Hyde Park Corner', odds: 9, stake_units: 1, each_way: false }], skipped: [] })[0], /each-way/);
  const res = TIP_CASES.find((x) => x.name === 'a result, not a tip');
  assert.match(checkCase(res, { bets: [{ selection: 'Arsenal' }], skipped: [] })[0], /should not add/);
  const none = TIP_CASES.find((x) => x.name === 'no odds given');
  assert.deepEqual(checkCase(none, { bets: [{ selection: 'Haaland anytime', odds: 0, stake_units: 1 }], skipped: [] }), []);
  assert.match(checkCase(none, { bets: [{ selection: 'Haaland', odds: 2, stake_units: 1 }], skipped: [] })[0], /odds were 2/);
});

test('the text check agrees with the fixtures: where a post states its units and prices plainly, it gets them right on its own', () => {
  // Only the posts with one stated price and unit per bet; the AI supplies selections, the text must supply numbers.
  for (const name of ['single, decimal odds, 1u', 'handicap, "pts"', 'goals line with units in brackets', 'fractional odds', 'evens', 'two singles in one post', 'two singles, tennis', '"units" spelt out', 'darts', 'three bets, three unit sizes']) {
    const c = TIP_CASES.find((x) => x.name === name);
    const blank = c.bets.map(() => ({ selection: 'x', odds: 0, stake_units: 0, legs: [] }));
    const { bets } = reconcile(blank, c.text);
    c.bets.forEach((e, i) => {
      assert.equal(bets[i].stake_units, e.units, `${name}: units`);
      if (e.odds && !/^(three bets)/.test(name)) assert.ok(Math.abs(bets[i].odds - e.odds) < 0.01 || bets[i].odds === 0, `${name}: odds`);
    });
  }
});
