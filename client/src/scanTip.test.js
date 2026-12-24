import test from 'node:test';
import assert from 'node:assert/strict';
import { advance, NUDGE_AT } from './scanTip.js';

// Types `n` bets in a row, returning what was shown after each.
function run(n, ctx = {}, state = { manual: 0 }) {
  const shown = [];
  for (let i = 0; i < n; i++) {
    const r = advance(state, ctx);
    state = r.state;
    shown.push(r.nudge);
  }
  return shown;
}

test('scan nudge after the 1st typed bet, again after three more, then scan + Pro after five more', () => {
  assert.deepEqual(NUDGE_AT, [1, 4, 9]);
  const s = run(12);
  assert.deepEqual(s, ['scan', null, null, 'scan', null, null, null, null, 'scan_pro', null, null, null]);
});

test('nothing else is ever shown after that', () => {
  const s = run(40);
  assert.deepEqual(s.map((x, i) => (x ? i + 1 : 0)).filter(Boolean), [1, 4, 9]);
});

test('Pro accounts never get the Pro prompt', () => {
  const s = run(9, { pro: true });
  assert.deepEqual(s.filter(Boolean), ['scan', 'scan', 'scan']);
});

test('someone who has scanned, or said "don\'t show again", gets no scan prompts', () => {
  assert.deepEqual(run(9, {}, { manual: 0, scanned: true }).filter(Boolean), ['pro'], 'free account: just the Pro prompt on the 9th');
  assert.deepEqual(run(9, {}, { manual: 0, off: true }).filter(Boolean), ['pro']);
  assert.deepEqual(run(9, { pro: true }, { manual: 0, scanned: true }).filter(Boolean), [], 'Pro and already scanning: nothing');
});

test('a free account with no scans left, or scanning switched off, is not pointed at scanning', () => {
  assert.deepEqual(run(9, { canScan: false }).filter(Boolean), ['pro']);
  assert.deepEqual(run(9, { canScan: false, pro: true }).filter(Boolean), []);
});

test('the count is only advanced by typed bets, one at a time', () => {
  const a = advance({ manual: 3 }, {});
  assert.equal(a.state.manual, 4);
  assert.equal(a.nudge, 'scan');
  assert.equal(a.stage, 1);
});

import { scansLow, winMoment, tipsterMoment, PRO_GAP_MS } from './scanTip.js';

const NOW = 1_800_000_000_000;
test('running low on scans: once at 1 left and once at 0 left each month, never at 2+', () => {
  assert.equal(scansLow({}, { remaining: 3, month: '2026-12', now: NOW }).nudge, null);
  const one = scansLow({}, { remaining: 1, month: '2026-12', now: NOW });
  assert.deepEqual(one.nudge, { kind: 'scans_low', remaining: 1 });
  assert.equal(scansLow(one.state, { remaining: 1, month: '2026-12', now: NOW + 2 * PRO_GAP_MS }).nudge, null, 'not twice for the same level');
  assert.equal(scansLow(one.state, { remaining: 0, month: '2026-12', now: NOW + 100 }).nudge, null, 'but not within a day of the last Pro prompt');
  assert.equal(scansLow(one.state, { remaining: 0, month: '2026-12', now: NOW + PRO_GAP_MS }).nudge?.remaining, 0);
  assert.equal(scansLow(one.state, { remaining: 1, month: '2027-01', now: NOW + 40 * 24 * 3600_000 }).nudge?.kind, 'scans_low', 'a new month starts again');
});

test('win moment: only when a new profit milestone is passed, and not on top of another Pro prompt', () => {
  assert.equal(winMoment({}, { netProfit: 10, now: NOW }).nudge, null);
  const a = winMoment({}, { netProfit: 62.5, now: NOW });
  assert.deepEqual(a.nudge, { kind: 'win', milestone: 50, netProfit: 62.5 });
  assert.equal(winMoment(a.state, { netProfit: 80, now: NOW + PRO_GAP_MS }).nudge, null, 'same milestone');
  assert.equal(winMoment(a.state, { netProfit: 120, now: NOW + 5 }).nudge, null, 'too soon after a Pro prompt');
  assert.equal(winMoment(a.state, { netProfit: 120, now: NOW + PRO_GAP_MS }).nudge?.milestone, 100);
  assert.equal(winMoment({}, { netProfit: -30, now: NOW }).nudge, null);
});

test('tipster moment: once per tipster, three at most, ignoring blank names', () => {
  assert.equal(tipsterMoment({}, { tipster: '  ', now: NOW }).nudge, null);
  const a = tipsterMoment({}, { tipster: 'Sny Betting', now: NOW });
  assert.deepEqual(a.nudge, { kind: 'tipster', tipster: 'Sny Betting' });
  assert.equal(tipsterMoment(a.state, { tipster: 'sny betting', now: NOW + PRO_GAP_MS }).nudge, null, 'same tipster, any case');
  let st = a.state, t = NOW;
  for (const name of ['B', 'C']) { t += PRO_GAP_MS; st = tipsterMoment(st, { tipster: name, now: t }).state; }
  assert.equal(st.tipsters.length, 3);
  assert.equal(tipsterMoment(st, { tipster: 'D', now: t + PRO_GAP_MS }).nudge, null, 'three is the limit');
});

import { shouldAskAfterSave, ASK_AFTER_SAVES } from './guest.js';
test('guests are asked to save their progress after their 1st, 3rd, 6th and 10th saved bet, then left alone', () => {
  assert.deepEqual(ASK_AFTER_SAVES, [1, 3, 6, 10]);
  const asked = Array.from({ length: 30 }, (_, i) => i + 1).filter(shouldAskAfterSave);
  assert.deepEqual(asked, [1, 3, 6, 10]);
});
