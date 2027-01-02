import test from 'node:test';
import assert from 'node:assert/strict';
import { unitTokens, oddsTokens, toDecimalOdds, reconcile, looksLikeResult, parseRaceCard, readRaceCard, boostPercentIn } from '../src/lib/tipParse.js';

test('unit sizes are read in every common spelling, in order', () => {
  assert.deepEqual(unitTokens('Arsenal to win 1u'), [1]);
  assert.deepEqual(unitTokens('1.5u\n0.25u\n0.1u'), [1.5, 0.25, 0.1]);
  assert.deepEqual(unitTokens('2 pts on Chelsea'), [2]);
  assert.deepEqual(unitTokens('0.5 units Over 2.5 goals'), [0.5]);
  assert.deepEqual(unitTokens('1 point e/w'), [1]);
  assert.deepEqual(unitTokens('STAKE 3U'), [3]);
});
test('things that look like units but are not are ignored', () => {
  assert.deepEqual(unitTokens('Over 2.5 goals at 1.9'), []);
  assert.deepEqual(unitTokens('Man Utd to win by 2 points'), [2], 'a known false positive, so the AI is checked against it rather than trusted over it');
  assert.deepEqual(unitTokens('Kick off 3pm, up 12 units this month'), [12]);
  assert.deepEqual(unitTokens('Ascot 3:30 tomorrow'), []);
  assert.deepEqual(unitTokens('ruled out'), []);
});
test('prices convert from any format', () => {
  assert.equal(toDecimalOdds('2.5'), 2.5);
  assert.equal(toDecimalOdds('5/2'), 3.5);
  assert.equal(toDecimalOdds('evens'), 2);
  assert.equal(toDecimalOdds('EVS'), 2);
  assert.equal(toDecimalOdds('+150'), 2.5);
  assert.equal(toDecimalOdds('-200'), 1.5);
  assert.equal(toDecimalOdds('1'), 0, 'a price must be above 1');
  assert.equal(toDecimalOdds('hello'), 0);
});
test('only clearly marked prices are picked up', () => {
  assert.deepEqual(oddsTokens('Arsenal to win @ 2.1'), [2.1]);
  assert.deepEqual(oddsTokens('Liverpool 1u @5/4'), [2.25]);
  assert.deepEqual(oddsTokens('Chelsea at 1.95'), [1.95]);
  assert.deepEqual(oddsTokens('1.85 odds Over 2.5 goals'), [1.85]);
  assert.deepEqual(oddsTokens('Over 2.5 goals 1.85'), [], 'a bare number is not guessed at');
  assert.deepEqual(oddsTokens('Sinner to win @ evens'), [2]);
});

const bet = (o) => ({ selection: 'x', odds: 0, stake_units: 0, legs: [], ...o });

test('one unit per bet: the text decides, in order (the Haaland case)', () => {
  const r = reconcile([bet({ selection: 'a' }), bet({ selection: 'b' }), bet({ selection: 'c' })], '1.5u\n0.25u\n0.1u');
  assert.deepEqual(r.bets.map((b) => b.stake_units), [1.5, 0.25, 0.1]);
  assert.equal(r.ambiguous, false);
});
test('a unit size the AI missed is filled in; one it got wrong is corrected', () => {
  assert.equal(reconcile([bet()], 'Arsenal to win 2pts').bets[0].stake_units, 2);
  assert.equal(reconcile([bet({ stake_units: 5 })], 'Arsenal to win 2pts').bets[0].stake_units, 2);
});
test('unit sizes that cannot be paired with the bets are flagged, not guessed', () => {
  const r = reconcile([bet({ selection: 'a' }), bet({ selection: 'b' })], 'Arsenal 1u, Chelsea 2u, Spurs 3u');
  assert.equal(r.ambiguous, true);
  assert.deepEqual(r.bets.map((b) => b.stake_units), [0, 0], 'nothing invented');
  // If the AI paired every bet with a unit size that really is in the post, an extra mention doesn't block it.
  const ok = reconcile([bet({ stake_units: 1 }), bet({ stake_units: 2 })], 'Arsenal 1u, Chelsea 2u, and 1u more banter');
  assert.equal(ok.ambiguous, false);
});
test('no unit sizes in the post is fine', () => {
  const r = reconcile([bet()], 'Arsenal to win at 2.1');
  assert.equal(r.ambiguous, false); assert.equal(r.bets[0].stake_units, 0);
});
test('a clearly marked price fills a missing one and corrects a wrong one', () => {
  assert.equal(reconcile([bet()], 'Arsenal @ 2.1').bets[0].odds, 2.1);
  assert.equal(reconcile([bet({ odds: 3.1 })], 'Arsenal @ 2.1').bets[0].odds, 2.1);
  assert.equal(reconcile([bet({ odds: 2.1 })], 'Arsenal @ 2.1').bets[0].odds, 2.1);
  assert.equal(reconcile([bet({ odds: 6.5 })], 'Saka + Arsenal win + over 2.5 goals').bets[0].odds, 6.5, 'no marked price: leave the AI answer');
});
test('absurd values are dropped', () => {
  const r = reconcile([bet({ stake_units: 500, odds: 99999 })], 'whatever');
  assert.equal(r.bets[0].stake_units, 0); assert.equal(r.bets[0].odds, 0);
});

test('each-way terms are not mistaken for the price (the reported failure: 8/1 read as 8)', () => {
  assert.deepEqual(oddsTokens('Hyde Park Corner 3:30 Ascot 1pt e/w @ 8/1 (1/4 odds, 3 places)'), [9]);
  assert.deepEqual(oddsTokens('Constitution Hill 0.5u each way @ 5/2, 1/5 the odds 4 places'), [3.5]);
  const r = reconcile([bet({ odds: 8, stake_units: 1 })], 'Hyde Park Corner 3:30 Ascot 1pt e/w @ 8/1 (1/4 odds, 3 places)');
  assert.equal(r.bets[0].odds, 9);
});
test('posts that read like results are recognised', () => {
  assert.equal(looksLikeResult('WINNER ✅ Arsenal won @ 2.1, +1.1u 🔥 another one in the bag'), true);
  assert.equal(looksLikeResult('Chelsea lost, -1u, onto the next one'), true);
  assert.equal(looksLikeResult('Landed again! +2.5 units today'), true);
  assert.equal(looksLikeResult('Good morning lads, big day of football today!'), false);
  assert.equal(looksLikeResult('Arsenal to win @ 2.1 1u'), false);
});
test('four bets from a post with three unit sizes is flagged, even if each bet got a size that appears in the post', () => {
  const r = reconcile([bet({ stake_units: 1 }), bet({ stake_units: 0.25 }), bet({ stake_units: 0.1 }), bet({ stake_units: 0.1 })], '1u\n0.25u\n0.1u');
  assert.equal(r.ambiguous, true);
});
test('units that put the biggest stake on the longest price are flagged (higher odds usually get a smaller stake)', () => {
  const sensible = reconcile([bet({ odds: 2.59 }), bet({ odds: 10.25 }), bet({ odds: 0 })], '1u\n0.25u\n0.1u');
  assert.equal(sensible.oddsOrder, false, '1u on 2.59, 0.25u on 10.25: as expected');
  const backwards = reconcile([bet({ odds: 10.25 }), bet({ odds: 2.59 })], '0.25u\n1u');
  assert.equal(backwards.oddsOrder, false);
  const odd = reconcile([bet({ odds: 2.59 }), bet({ odds: 10.25 })], '0.25u\n1u');
  assert.equal(odd.oddsOrder, true, '1u on the 10.25 shot and 0.25u on the 2.59 looks the wrong way round');
  assert.equal(reconcile([bet({ odds: 0 }), bet({ odds: 0 })], '1u\n0.25u').oddsOrder, false, 'no prices, no opinion');
  assert.equal(reconcile([bet({ odds: 3 }), bet({ odds: 5 })], '1u\n1u').oddsOrder, false, 'equal stakes are fine');
});
test('one bundled bet whose selections match the number of unit sizes is split into one bet per selection', () => {
  const builder = bet({ selection: 'Stepanov 2+ / Stepanov 3+', bet_type: 'Bet builder', odds: 0, legs: [{ selection: 'Stepanov 2+ goals', odds: 0 }, { selection: 'Stepanov 3+ goals', odds: 0 }] });
  const r = reconcile([builder], '1.5u\n0.1u');
  assert.equal(r.bets.length, 2);
  assert.deepEqual(r.bets.map((b) => b.selection), ['Stepanov 2+ goals', 'Stepanov 3+ goals']);
  assert.deepEqual(r.bets.map((b) => b.stake_units), [1.5, 0.1]);
  assert.deepEqual(r.bets.map((b) => b.bet_type), ['Single', 'Single']);
  // A real accumulator with ONE unit size is left alone.
  const acca = bet({ selection: 'A / B', bet_type: 'Accumulator', odds: 3, legs: [{ selection: 'A', odds: 1.5 }, { selection: 'B', odds: 2 }] });
  assert.equal(reconcile([acca], '2u').bets.length, 1);
  // ...and so is one whose leg count does not match the unit sizes.
  assert.equal(reconcile([acca], '1u\n2u\n3u').bets.length, 1);
});
test('a racing card is read line by line: course, time, runner, price, each-way', () => {
  const t = 'Chantilly\n10:42 - Reach The Sky 6/5\n11:17 - Namaari 9/4\n\nMoulins\n12:44 - Mieux Qu’Avant 5/1 EW\n13:19 - Etonnant evens 1u';
  const r = parseRaceCard(t);
  assert.deepEqual(r.map((b) => b.selection), ['Reach The Sky', 'Namaari', 'Mieux Qu’Avant', 'Etonnant']);
  assert.deepEqual(r.map((b) => b.odds), [2.2, 3.25, 6, 2]);
  assert.deepEqual(r.map((b) => b.event), ['Chantilly 10:42', 'Chantilly 11:17', 'Moulins 12:44', 'Moulins 13:19']);
  assert.equal(r[2].each_way, true); assert.equal(r[0].each_way, undefined);
  assert.equal(r[0].sport, 'Horse Racing');
  // ordinary chat and other lists are not mistaken for a racing card
  assert.deepEqual(parseRaceCard('Arsenal to win at 2.1, big one'), []);
  assert.deepEqual(parseRaceCard('Kick off 15:00 - Arsenal v Chelsea'), [], 'no price: not a runner line');
});

test('EW is recognised wherever it sits, with the place terms when given', () => {
  const t = 'Chantilly\n10:42 - Reach The Sky 6/5\n11:17 - EW Namaari 9/4\n11:52 - Fashion City (EW) 3/1\n12:44 - Mieux Qu’Avant 5/1 EW 1/4 odds 3 places\n13:19 - Etonnant 4/1 each way';
  const r = parseRaceCard(t);
  assert.deepEqual(r.map((b) => !!b.each_way), [false, true, true, true, true]);
  assert.deepEqual(r.map((b) => b.selection), ['Reach The Sky', 'Namaari', 'Fashion City', 'Mieux Qu’Avant', 'Etonnant'], 'the EW marker is not part of the name');
  assert.equal(r[3].ew_fraction, '1/4'); assert.equal(r[3].ew_places, 3);
  assert.equal(r[1].ew_fraction, '1/5', 'no terms given: the usual 1/5');
});
test('an each-way marker the AI missed is applied to the right bet only', () => {
  const horse = (selection) => bet({ selection, bet_type: 'Single', odds: 9, stake_units: 1, legs: [] });
  const r = reconcile([horse('Hyde Park Corner'), horse('Other Horse')], 'Hyde Park Corner 1u EW 8/1\nOther Horse 1u 8/1');
  assert.deepEqual(r.bets.map((b) => !!b.each_way), [true, false]);
  // A single bet with the marker anywhere in the post
  assert.equal(reconcile([horse('Hyde Park Corner')], 'Tip of the day: Hyde Park Corner 8/1, e/w, 1u').bets[0].each_way, true);
  // An accumulator is never each-way, whatever the post says
  const acca = bet({ selection: 'A / B', bet_type: 'Accumulator', odds: 3, legs: [{ selection: 'A', odds: 1.5 }, { selection: 'B', odds: 2 }] });
  assert.equal(!!reconcile([acca], 'A / B acca 1u (no ew)').bets[0].each_way, false);
});

test('runners joined by "&" on one race line are separate bets', () => {
  const r = parseRaceCard('Pau ⛰️\n10:45 - Ninja D’Aubrelle 4/1 & Katarakt 7/1 EW\n12:27 - Alhena 5/1 EW\n13:12 - Kandy Park 11/4\n13:47 - Mogambo 7/2');
  assert.equal(r.length, 5);
  assert.deepEqual(r.map((b) => b.selection), ['Ninja D’Aubrelle', 'Katarakt', 'Alhena', 'Kandy Park', 'Mogambo']);
  assert.deepEqual(r.map((b) => !!b.each_way), [false, true, true, false, false], 'EW goes with the price it follows');
  assert.deepEqual(r.map((b) => b.event), ['Pau 10:45', 'Pau 10:45', 'Pau 12:27', 'Pau 13:12', 'Pau 13:47']);
  assert.deepEqual(r.map((b) => b.odds), [5, 8, 6, 3.75, 4.5]);
});

test('when the AI splits an "&" line itself, EW still goes only to the runner it follows', () => {
  const horse = (selection, odds) => bet({ selection, bet_type: 'Single', odds, legs: [] });
  const r = reconcile([horse('Ninja D’Aubrelle', 5), horse('Katarakt', 8)], '10:45 - Ninja D’Aubrelle 4/1 & Katarakt 7/1 EW');
  assert.deepEqual(r.bets.map((b) => !!b.each_way), [false, true]);
});

test('a fraction the AI turned into decimal without the +1 is corrected from the post (7/2 is 4.5, not 3.5)', () => {
  const horse = (selection, odds) => bet({ selection, bet_type: 'Single', odds, legs: [] });
  const one = reconcile([horse('Highland Fling', 3.5)], 'Highland Fling 14:40 Cheltenham 7/2 each way (1/5 odds, 5 places) (0.5u)');
  assert.equal(one.bets[0].odds, 4.5);
  // Each runner is only ever corrected from its OWN line: Etonnant\'s 4/1 must not "fix" Fashion City\'s 4.0 (= 3/1).
  const two = reconcile([horse('Fashion City', 4), horse('Etonnant', 5)], 'Fashion City 3/1\nEtonnant 4/1');
  assert.deepEqual(two.bets.map((b) => b.odds), [4, 5]);
  // A correct reading, and a decimal price, are left alone
  assert.equal(reconcile([horse('Highland Fling', 4.5)], 'Highland Fling 7/2').bets[0].odds, 4.5);
  assert.equal(reconcile([horse('Arsenal', 2.1)], 'Arsenal @ 2.1, 1/5 odds').bets[0].odds, 2.1);
});
test('in a text-only post, each-way is dropped from a runner whose own line never says EW', () => {
  const horse = (selection, ew) => bet({ selection, bet_type: 'Single', odds: 9, legs: [], ...(ew ? { each_way: true, ew_fraction: '1/5', ew_places: 3 } : {}) });
  const text = '10:45 - Tiger Lily 8/1 & Iron Duke 5/1 EW';
  const r = reconcile([horse('Tiger Lily', true), horse('Iron Duke', true)], text, { textOnly: true });
  assert.deepEqual(r.bets.map((b) => !!b.each_way), [false, true]);
  assert.equal(r.bets[0].ew_fraction, undefined);
  // From a slip picture the AI may have seen each-way terms the caption doesn't mention: leave it be.
  const pic = reconcile([horse('Tiger Lily', true)], 'Tiger Lily 8/1', { textOnly: false });
  assert.equal(pic.bets[0].each_way, true);
});
test('a post that is only a racing list is recognised as one; a mixed post is not', () => {
  assert.equal(readRaceCard('Pau\n10:45 - A Horse 4/1\n12:27 - B Horse 5/1 EW').pure, true);
  assert.equal(readRaceCard('Big day today lads!\nPau\n10:45 - A Horse 4/1').pure, false);
  assert.equal(readRaceCard('Arsenal to win 2.1').pure, false);
});

test('a bet the post calls a double/treble/acca is a multi-event bet even if the AI called it a bet builder', () => {
  const builder = (selection) => bet({ selection, bet_type: 'Bet builder', odds: 3.82, event: 'Celta Vigo v Barcelona', legs: [{ selection: 'Celta Vigo to win', odds: 0 }, { selection: 'Arsenal to win', odds: 0 }] });
  const r = reconcile([bet({ selection: 'Barcelona to win', bet_type: 'Single', odds: 1.85 }), builder('Celta Vigo to win / Arsenal to win')],
    '1) Barcelona to win @ 1.85 2u\n2) Double: Celta Vigo & Arsenal to win @ 3.82 0.1u');
  assert.deepEqual(r.bets.map((b) => b.bet_type), ['Single', 'Double']);
  assert.equal(r.bets[1].event, '', 'an accumulator has no single event');
  assert.equal(reconcile([builder('Celta Vigo to win / Arsenal to win')], 'Treble: Celta Vigo, Arsenal and Spurs all to win @ 3.82 1u').bets[0].bet_type, 'Double', 'two legs listed: the leg count decides');
  // a real bet builder is left alone, and so is a post that says both
  assert.equal(reconcile([builder('Saka to score / Arsenal win')], 'Arsenal v Chelsea bet builder: Saka to score + Arsenal win @ 3.82 1u').bets[0].bet_type, 'Bet builder');
  assert.equal(reconcile([builder('Saka to score / Arsenal win')], 'Same game multi: Saka to score + Arsenal win @ 3.82 1u').bets[0].bet_type, 'Bet builder');
});

test('a percentage winnings boost is read in its usual spellings, and a price boost is not one', () => {
  for (const [t, n] of [['25% boost', 25], ['+25% boost', 25], ['50% winnings boost', 50], ['Profit Boost 30%', 30], ['profit boost: 30%', 30], ['+20% WB', 20], ['WB 15%', 15], ['acca boost 40%', 40], ['Boost +50%', 50], ['25% Profit Boost applied', 25], ['12.5% boost', 12.5]]) {
    assert.equal(boostPercentIn(t), n, t);
  }
  for (const t of ['boosted to 5/1 (was 4/1)', '25% odds boost', 'price boost 25%', 'Over 2.5 goals +25%', 'Arsenal to win at 2.1', 'boosted price 3.0']) {
    assert.equal(boostPercentIn(t), 0, t);
  }
});
test('each bet gets the boost on its own line; one that covers every bet applies to all', () => {
  const sel = (selection, extra = {}) => bet({ selection, bet_type: 'Single', odds: 3, legs: [], ...extra });
  const r = reconcile([sel('Haaland anytime'), sel('Saka anytime'), sel('Palmer anytime')], 'Haaland anytime 2/1 25% boost\nSaka anytime 2/1\nPalmer anytime 2/1 +50% WB');
  assert.deepEqual(r.bets.map((b) => b.boost || 0), [0.25, 0, 0.5]);
  const all = reconcile([sel('Haaland anytime'), sel('Saka anytime')], 'All with 30% boost\nHaaland anytime 2/1\nSaka anytime 2/1');
  assert.deepEqual(all.bets.map((b) => b.boost), [0.3, 0.3]);
  // one bet: a boost anywhere in the post is its boost
  assert.equal(reconcile([sel('Haaland anytime')], 'Boosted special ⚡ 25% winnings boost\nHaaland anytime 2/1').bets[0].boost, 0.25);
  // what the AI found is kept when the text says nothing
  assert.equal(reconcile([sel('Haaland anytime', { boost: 0.4 })], 'Haaland anytime 2/1').bets[0].boost, 0.4);
});

test('a bet builder read as just its match title is labelled a builder and flagged to check', () => {
  // A forwarded post: the slip picture lists three selections under "Bournemouth v Aston Villa 2.60", the caption says Bet Builder @ 3.40 boosted.
  const text = 'Bournemouth v Aston Villa\n\nBet Builder @ 3.40 (Bet365 - Boosted)\n\nOnly place with the 50% boost!';
  const read = bet({ selection: 'Bournemouth v Aston Villa', event: 'Bournemouth v Aston Villa', sport: 'Football', bet_type: 'Single', odds: 2.6, boost: 0.5 });
  const r = reconcile([read], text);
  assert.equal(r.bets[0].bet_type, 'Bet builder', 'the post says bet builder');
  assert.equal(r.bets[0].odds, 2.6, 'the 2.60 price and 50% boost are kept, not replaced by the boosted 3.40');
  assert.equal(r.bets[0].boost, 0.5);
  assert.equal(r.ambiguous, true, 'only the match was read, so a person should check it');
});
test('a real pick is not mistaken for a bare match', () => {
  assert.equal(reconcile([bet({ selection: 'Arsenal to win', event: 'Arsenal v Chelsea', bet_type: 'Single', odds: 2 })], 'Arsenal to win @ 2.0 1u').ambiguous, false);
  assert.equal(reconcile([bet({ selection: 'Saka to score / Arsenal win', event: 'Arsenal v Chelsea', bet_type: 'Bet builder', odds: 3.8, legs: [{ selection: 'Saka to score', odds: 0 }, { selection: 'Arsenal win', odds: 0 }] })], 'Bet builder @ 3.8 1u').ambiguous, false);
});
