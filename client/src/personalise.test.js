import test from 'node:test';
import assert from 'node:assert/strict';
import { personalise, tilesFor, GOAL_TILES, PRO_TILES } from './personalise.js';

const PRO = { pro: true };
test('one goal gives that goal\'s four tiles; several goals take turns', () => {
  assert.deepEqual(tilesFor(['profit'], PRO), ['netProfit', 'roi', 'winRate', 'totalStaked']);
  assert.deepEqual(tilesFor(['fun'], PRO), ['netProfit', 'winRate', 'totalBets', 'biggestWin']);
  assert.deepEqual(tilesFor(['profit', 'discipline'], PRO), ['netProfit', 'avgStake', 'roi', 'totalStaked']);
  assert.deepEqual(tilesFor(['discipline', 'profit'], PRO), ['avgStake', 'netProfit', 'totalStaked', 'roi']);
  const all = tilesFor(['profit', 'discipline', 'analyse', 'fun'], PRO);
  assert.equal(all.length, 4);
  assert.equal(new Set(all).size, 4);
  assert.equal(tilesFor([]), null, 'no goal chosen: leave the dashboard as it is');
  assert.equal(tilesFor(['nonsense']), null);
  for (const g of Object.keys(GOAL_TILES)) assert.equal(new Set(GOAL_TILES[g]).size, 4);
});

test('someone who bets a lot gets an open-bets tile, in a way that keeps four tiles', () => {
  assert.deepEqual(personalise({ goal: ['profit'], volume: ['lots'] }).dashTiles, ['netProfit', 'roi', 'winRate', 'pending']);
  assert.deepEqual(personalise({ volume: ['lots'] }).dashTiles, ['netProfit', 'winRate', 'totalBets', 'pending']);
  assert.ok(personalise({ goal: ['profit'], volume: ['lots'] }).notes.some((n) => /open bets/i.test(n)));
  assert.deepEqual(personalise({ goal: ['profit'], volume: ['some'] }).dashTiles, GOAL_TILES.profit);
});

test('exactly one sport (not "Other") is filled in and its box hidden', () => {
  const p = personalise({ sports: ['Horse Racing'] });
  assert.equal(p.defaultSport, 'Horse Racing');
  assert.equal(p.hideSport, true);
  assert.equal(personalise({ sports: ['Football', 'Tennis'] }).hideSport, false);
  assert.equal(personalise({ sports: ['Other'] }).hideSport, false);
  assert.equal(personalise({ sports: [] }).hideSport, false);
});

test('tipster followers get the tipster box first; low-volume bettors get their month open', () => {
  assert.equal(personalise({ trackingStyle: ['tipster'] }).tipsterFirst, true);
  assert.equal(personalise({ trackingStyle: ['own'] }).tipsterFirst, false);
  const few = personalise({ volume: ['few'] });
  assert.equal(few.volume, 'few');
  assert.ok(few.notes.some((n) => /latest month/i.test(n)));
});

test('nothing answered means nothing changes and nothing is claimed', () => {
  const p = personalise({});
  assert.equal(p.dashTiles, null);
  assert.equal(p.defaultSport, '');
  assert.deepEqual(p.notes, []);
});

test('the notes read as plain sentences', () => {
  const p = personalise({ goal: ['discipline'], sports: ['Football'], trackingStyle: ['tipster'], volume: ['lots'] }, PRO);
  assert.match(p.notes[0], /^Your dashboard leads with average stake, total staked, biggest loss and open bets\.$/);
  assert.equal(p.notes.length, 4);
});

test('a free account is never given the Pro tiles, and always still gets four', () => {
  for (const goals of [['discipline'], ['analyse'], ['fun'], ['profit'], ['discipline', 'fun'], ['profit', 'discipline', 'analyse', 'fun']]) {
    const t = tilesFor(goals);
    assert.equal(t.length, 4, goals.join('+'));
    assert.equal(new Set(t).size, 4);
    assert.ok(t.every((k) => !PRO_TILES.includes(k)), `${goals.join('+')} -> ${t}`);
  }
  assert.deepEqual(tilesFor(['discipline']), ['avgStake', 'totalStaked', 'totalBets', 'pending']);
  assert.deepEqual(tilesFor(['fun']), ['netProfit', 'winRate', 'totalBets', 'avgStake']);
  assert.deepEqual(tilesFor(['profit']), GOAL_TILES.profit, 'profit was already all free');
  assert.deepEqual(tilesFor(['discipline'], { pro: true }), GOAL_TILES.discipline, 'Pro still gets the deeper ones');
  assert.deepEqual(PRO_TILES.sort(), ['biggestLoss', 'biggestWin', 'currentStreak', 'longestWin']);
});
