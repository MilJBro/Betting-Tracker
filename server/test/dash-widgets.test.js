import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSettings, normaliseWidgets, DEFAULT_SETTINGS } from '../src/lib/defaults.js';

const keys = (l) => l.map((w) => w.key);

test('a new account gets the usual home screen, with the extra widgets switched off', () => {
  const s = mergeSettings(null);
  assert.deepEqual(keys(s.dashWidgets), ['tiles', 'profit', 'quickStats', 'recent', 'openBets', 'bankroll', 'offers']);
  assert.deepEqual(s.dashWidgets.filter((w) => !w.enabled).map((w) => w.key), ['bankroll', 'offers']);
});

test('existing accounts with no widget list keep the same home screen as before', () => {
  const s = mergeSettings({ currency: 'GBP' });
  assert.deepEqual(s.dashWidgets, DEFAULT_SETTINGS.dashWidgets);
});

test('a saved order and on/off choices are kept; unknown or repeated widgets are dropped; new ones are added at the end', () => {
  const out = normaliseWidgets([
    { key: 'recent', enabled: true }, { key: 'nonsense', enabled: true }, { key: 'tiles', enabled: false },
    { key: 'recent', enabled: false }, { key: 'openBets' }, null, 'x',
  ]);
  assert.deepEqual(keys(out), ['recent', 'tiles', 'openBets', 'profit', 'quickStats', 'bankroll', 'offers']);
  assert.equal(out[0].enabled, true, 'the first of a repeated key wins');
  assert.equal(out.find((w) => w.key === 'tiles').enabled, false);
  assert.equal(out.find((w) => w.key === 'openBets').enabled, true);
  assert.equal(out.find((w) => w.key === 'profit').enabled, true);
  assert.equal(out.find((w) => w.key === 'bankroll').enabled, false);
});

test('garbage in, a sensible list out', () => {
  assert.deepEqual(normaliseWidgets('hello'), DEFAULT_SETTINGS.dashWidgets);
  assert.deepEqual(normaliseWidgets(null), DEFAULT_SETTINGS.dashWidgets);
});
