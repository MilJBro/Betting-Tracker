import test from 'node:test';
import assert from 'node:assert/strict';
import { personalise, tilesFor, GOAL_TILES } from './personalise.js';

test('one goal gives that goal\'s four tiles; several goals take turns', () => {
  assert.deepEqual(tilesFor(['profit']), ['netProfit', 'roi', 'winRate', 'totalStaked']);
  assert.deepEqual(tilesFor(['fun']), ['netProfit', 'winRate', 'totalBets', 'biggestWin']);
  assert.deepEqual(tilesFor(['profit', 'discipline']), ['netProfit', 'avgStake', 'roi', 'totalStaked']);
  assert.deepEqual(tilesFor(['discipline', 'profit']), ['avgStake', 'netProfit', 'totalStaked', 'roi']);
  const all = tilesFor(['profit', 'discipline', 'analyse', 'fun']);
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
  const p = personalise({ goal: ['discipline'], sports: ['Football'], trackingStyle: ['tipster'], volume: ['lots'] });
  assert.match(p.notes[0], /^Your dashboard leads with average stake, total staked, biggest loss and open bets\.$/);
  assert.equal(p.notes.length, 4);
});
