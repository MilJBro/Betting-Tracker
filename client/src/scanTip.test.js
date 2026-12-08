import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowScanTip } from './scanTip.js';

const DAY = 24 * 3600 * 1000;
test('scan tip: shows first time, then at most once a day, five times in total', () => {
  const now = 1_800_000_000_000;
  assert.equal(shouldShowScanTip({ now, state: {} }), true);
  assert.equal(shouldShowScanTip({ now, state: { n: 1, at: now - 3600_000 } }), false, 'not twice in one day');
  assert.equal(shouldShowScanTip({ now, state: { n: 1, at: now - DAY - 1 } }), true);
  assert.equal(shouldShowScanTip({ now, state: { n: 5, at: now - 10 * DAY } }), false, 'five is the limit');
});
test('scan tip: never shows once they have scanned or opted out', () => {
  const now = 1_800_000_000_000;
  assert.equal(shouldShowScanTip({ now, state: { scanned: true } }), false);
  assert.equal(shouldShowScanTip({ now, state: { off: true } }), false);
});
