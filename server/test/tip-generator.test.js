// The owner's custom tip-reader check: samples built to order, each with what a correct reading looks like.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCases, TIP_CATEGORIES, MAX_GENERATED } from '../src/lib/tipGenerator.js';
import { checkCase, runTipSelfTest } from '../src/lib/tipFixtures.js';
import { parseRaceCard, unitTokens } from '../src/lib/tipParse.js';

// A reader that gives exactly the answer the sample expects: if the expectations and checks agree with each
// other, every generated sample passes it. (The real AI is what the owner is testing, not this.)
const oracle = (cases) => {
  const byText = new Map(cases.map((c) => [c.text, c]));
  return async ({ text }) => {
    const c = byText.get(text);
    const bets = c.bets.map((e) => ({
      selection: (e.sel.source.replace(/\\/g, '') || 'x') + ' ' + text.slice(0, 20), odds: e.odds || 0, stake_units: e.units || 0,
      each_way: !!e.ew, boost: e.boost || 0, bet_type: e.type || 'Single', event: '',
    }));
    return { bets, skipped: [], unsure: false };
  };
};

test('every category and mix of types builds the number asked for, the same each time for one seed', () => {
  for (const cat of TIP_CATEGORIES.filter((c) => !c.fixed)) {
    const a = generateCases({ category: cat.key, count: 12, seed: 42 });
    const b = generateCases({ category: cat.key, count: 12, seed: 42 });
    assert.equal(a.length, 12, cat.key);
    assert.deepEqual(a.map((c) => c.text), b.map((c) => c.text), `${cat.key}: same seed, same samples`);
    assert.notDeepEqual(a.map((c) => c.text), generateCases({ category: cat.key, count: 12, seed: 43 }).map((c) => c.text), `${cat.key}: new seed, new samples`);
    for (const c of a) { assert.ok(c.text.length > 3); assert.ok(c.bets.length >= 1); }
  }
  assert.equal(generateCases({ category: 'horse', count: 500, seed: 1 }).length, MAX_GENERATED, 'capped');
  assert.throws(() => generateCases({ category: 'nonsense' }));
  assert.throws(() => generateCases({ category: 'football', types: ['nonsense'] }));
});

test('only the chosen kinds of bet are built, and a run uses many different layouts', () => {
  const acc = generateCases({ category: 'football', count: 20, types: ['acca'], seed: 5 });
  assert.ok(acc.every((c) => c.bets.every((b) => ['Double', 'Treble', 'Accumulator'].includes(b.type))), 'doubles, trebles and accumulators only');
  assert.ok(new Set(acc.map((c) => c.bets[0].type)).size >= 2, 'a mix of them');
  const bb = generateCases({ category: 'football', count: 9, types: ['builder'], seed: 5 });
  assert.ok(bb.every((c) => c.bets.every((b) => b.type === 'Bet builder')));
  const mix = generateCases({ category: 'football', count: 26, seed: 9 });
  const types = new Set(mix.flatMap((c) => c.bets.map((b) => b.type || 'plain')));
  assert.ok((types.has('Accumulator') || types.has('Treble') || types.has('Double')) && types.has('Bet builder'), 'a football mix has multiples and builders');
  assert.ok(mix.some((c) => c.bets.length > 1), 'and posts with several bets');
  const horses = generateCases({ category: 'horse', count: 16, seed: 3 });
  assert.ok(new Set(horses.map((c) => c.name.replace(/^\d+\.\s*/, ''))).size >= 10, 'horse tips come in many different layouts');
});

test('a reader that answers exactly as expected passes every generated sample (expectations and checks agree)', async () => {
  for (const category of ['horse', 'football', 'other', 'mixed']) {
    const cases = generateCases({ category, count: 40, seed: 11 });
    const r = await runTipSelfTest({ reader: oracle(cases), cases });
    assert.equal(r.total, 40);
    // the oracle's made-up selection text has to satisfy each sample's own selection check
    const bad = r.failures.filter((f) => f.problems.some((p) => !/selection was/.test(p)));
    assert.deepEqual(bad.map((f) => [f.name, f.problems]), [], `${category}: only selection wording may differ in this oracle`);
    assert.ok(r.results.length === 40, 'every sample is reported, not just failures');
  }
});

test('generated racing lists and unit lists are consistent with what the bot parses from the text', () => {
  for (const c of generateCases({ category: 'horse', count: 40, types: ['card'], seed: 8 })) {
    if (/unit size each/.test(c.name)) { assert.equal(unitTokens(c.text).length, c.bets.length, c.name); continue; }
    const parsed = parseRaceCard(c.text);
    assert.equal(parsed.length, c.bets.length, `${c.name}: the card parser finds the same number of runners`);
    parsed.forEach((p, i) => { assert.ok(c.bets[i].sel.test(p.selection), `${c.name}: runner ${i + 1}`); assert.equal(!!p.each_way, !!c.bets[i].ew, `${c.name}: EW on runner ${i + 1}`); });
  }
  for (const c of generateCases({ category: 'football', count: 30, types: ['multi'], seed: 2 })) {
    if (/units listed underneath/.test(c.name) || c.bets.length < 2) continue;
    assert.equal(unitTokens(c.text).length, c.bets.length, `${c.name}: one unit size per bet`);
  }
});

test('checkCase still flags a wrong reading of a generated sample', () => {
  const [c] = generateCases({ category: 'horse', count: 1, types: ['ew'], seed: 4 });
  const wrong = { bets: [{ selection: 'Something else', odds: 99, stake_units: 9, each_way: false, bet_type: 'Single' }], skipped: [] };
  assert.ok(checkCase(c, wrong).length >= 2);
});
