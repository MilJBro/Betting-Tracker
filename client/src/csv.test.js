import test from 'node:test';
import assert from 'node:assert/strict';
import { betsToCsv, csvToBets } from './csv.js';

const acca = { placed_at: '2026-12-20', sport: 'Football', event: '', selection: 'Arsenal / Spurs, "the lot"', bet_type: 'Double', bookmaker: 'Bet365', tipster: '', stake: 10, odds: 3.15, status: 'won', payout: 31.5, tags: ['a', 'b'], legs: [{ selection: 'Arsenal', odds: 1.5 }, { selection: 'Spurs | north', odds: 2.1 }], each_way: false, boost: 0 };
const ew = { placed_at: '2026-12-21', sport: 'Horse Racing', event: 'Ascot 14:30', selection: 'Frankel', bet_type: 'Single', stake: 10, odds: 8, status: 'placed', payout: 13.75, tags: [], legs: [], each_way: true, ew_fraction: '1/4', ew_places: 4, boost: 0.25 };
const builder = { placed_at: '2026-12-22', sport: 'Football', event: 'A v B', selection: 'x / y', bet_type: 'Bet builder', stake: 5, odds: 7.5, status: 'lost', payout: 0, tags: [], legs: [{ selection: 'x', odds: 0 }, { selection: 'y', odds: 0 }], boost: 0.5 };

test('a CSV export gives the same acca, each-way and bet builder back on import', () => {
  const { bets, skipped } = csvToBets(betsToCsv([acca, ew, builder]));
  assert.equal(skipped, 0); assert.equal(bets.length, 3);
  assert.deepEqual(bets[0].legs, [{ selection: 'Arsenal', odds: 1.5 }, { selection: 'Spurs / north', odds: 2.1 }]);
  assert.equal(bets[0].selection, 'Arsenal / Spurs, "the lot"');
  assert.equal(bets[1].each_way, true); assert.equal(bets[1].ew_fraction, '1/4'); assert.equal(bets[1].ew_places, 4); assert.equal(bets[1].boost, 0.25); assert.equal(bets[1].stake, 10);
  assert.deepEqual(bets[2].legs, [{ selection: 'x', odds: 0 }, { selection: 'y', odds: 0 }]); assert.equal(bets[2].boost, 0.5);
});

test('files without the new columns (older exports, other trackers) still import as before', () => {
  const { bets } = csvToBets('Date,Selection,Stake,Odds,Status\n2026-12-01,Arsenal,10,2.5,won\n');
  assert.equal(bets.length, 1); assert.equal(bets[0].each_way, undefined); assert.equal(bets[0].legs, undefined); assert.equal(bets[0].status, 'won');
});

test('boost can be written as 30%, 30 or 0.3', () => {
  for (const b of ['30%', '30', '0.3']) assert.equal(csvToBets(`Selection,Stake,Boost\nA,10,${b}\n`).bets[0].boost, 0.3, b);
});
