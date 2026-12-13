import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAnyOdds, allFormats, singleBet, eachWay, accumulator, hedge } from './calc.js';

test('odds can be typed in any format', () => {
  assert.equal(parseAnyOdds('5/2'), 3.5);
  assert.equal(parseAnyOdds('2.5'), 2.5);
  assert.equal(parseAnyOdds('+150'), 2.5);
  assert.equal(parseAnyOdds('-200'), 1.5);
  assert.equal(parseAnyOdds('evens'), 2);
  assert.equal(parseAnyOdds('Evs'), 2);
  assert.equal(parseAnyOdds('11/10'), 2.1);
  assert.equal(parseAnyOdds('abc'), 0);
  assert.equal(parseAnyOdds('1'), 0);
  assert.equal(parseAnyOdds('+50'), 0);
  assert.equal(parseAnyOdds('5/0'), 0);
  assert.equal(parseAnyOdds(''), 0);
});

test('converter shows every format and the implied chance', () => {
  assert.deepEqual(allFormats(3.5), { decimal: '3.50', fractional: '5/2', american: '+250', implied: 28.57 });
  assert.equal(allFormats(1), null);
});

test('single bet, with a boost and as a free bet', () => {
  assert.deepEqual(singleBet({ stake: 10, odds: 3 }), { profit: 20, return: 30, stake: 10, cost: 10 });
  assert.equal(singleBet({ stake: 10, odds: 3, boost: 0.5 }).return, 40);
  const fb = singleBet({ stake: 10, odds: 3, freeBet: true });
  assert.equal(fb.return, 20); assert.equal(fb.cost, 0);
  assert.equal(singleBet({ stake: 0, odds: 3 }), null);
});

test('each-way: win and place parts', () => {
  const r = eachWay({ stake: 10, odds: 5, fraction: '1/4' });
  assert.equal(r.outlay, 20);
  assert.equal(r.win, 10 * 5 + 10 * (1 + 4 * 0.25)); // 50 + 20
  assert.equal(r.place, 20);
  assert.equal(r.placeProfit, 0);
  assert.equal(r.loseProfit, -20);
});

test('accumulator: combined price, voids and a losing leg', () => {
  const legs = [{ odds: 2, result: 'win' }, { odds: 3, result: 'win' }, { odds: 1.5, result: 'win' }];
  const a = accumulator({ legs, stake: 10 });
  assert.equal(a.combined, 9);
  assert.equal(a.returnIfAllWin, 90);
  assert.equal(a.current.return, 90);
  const v = accumulator({ legs: [{ ...legs[0] }, { ...legs[1], result: 'void' }, legs[2]], stake: 10 });
  assert.equal(v.current.odds, 3);
  assert.equal(v.current.return, 30);
  const l = accumulator({ legs: [legs[0], { ...legs[1], result: 'lose' }, legs[2]], stake: 10 });
  assert.equal(l.current.profit, -10);
  assert.equal(l.current.return, 0);
  assert.equal(accumulator({ legs: [legs[0]], stake: 10 }), null);
});

test('hedge: the same profit whichever side wins', () => {
  const h = hedge({ backStake: 10, backOdds: 5, otherOdds: 2 });
  assert.equal(h.hedgeStake, 25);
  assert.equal(h.ifBackWins, h.ifOtherWins);
  assert.equal(h.profitEither, 15);
  const l = hedge({ backStake: 10, backOdds: 5, otherOdds: 2, mode: 'lay', commission: 0.05 });
  assert.ok(Math.abs(l.ifBackWins - l.ifOtherWins) < 0.02);
  assert.ok(l.profitEither > 0);
  // no commission lay: stake = S*A/B
  assert.equal(hedge({ backStake: 10, backOdds: 5, otherOdds: 2, mode: 'lay' }).hedgeStake, 25);
});
