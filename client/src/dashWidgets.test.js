import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveWidgets, moveWidget, DEFAULT_WIDGETS, WIDGET_CATALOG } from './dashWidgets.js';

const keys = (l) => l.map((w) => w.key);

test('every widget has a catalogue entry and the default list covers them all, once', () => {
  assert.deepEqual(keys(DEFAULT_WIDGETS).sort(), WIDGET_CATALOG.map((w) => w.key).sort());
});

test('a saved list is kept; missing widgets are added switched off; junk is dropped', () => {
  const out = resolveWidgets([{ key: 'recent', enabled: true }, { key: 'x', enabled: true }, { key: 'tiles', enabled: false }]);
  assert.deepEqual(keys(out).slice(0, 2), ['recent', 'tiles']);
  assert.equal(out.find((w) => w.key === 'tiles').enabled, false);
  assert.equal(out.length, WIDGET_CATALOG.length);
  assert.equal(out.find((w) => w.key === 'bankroll').enabled, false);
  assert.deepEqual(resolveWidgets(undefined), DEFAULT_WIDGETS);
});

test('moving a widget up or down swaps it with its neighbour and stops at the ends', () => {
  const l = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
  assert.deepEqual(keys(moveWidget(l, 1, -1)), ['b', 'a', 'c']);
  assert.deepEqual(keys(moveWidget(l, 1, 1)), ['a', 'c', 'b']);
  assert.equal(moveWidget(l, 0, -1), l);
  assert.equal(moveWidget(l, 2, 1), l);
  assert.deepEqual(keys(l), ['a', 'b', 'c'], 'the original is untouched');
});
