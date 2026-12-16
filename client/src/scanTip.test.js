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
