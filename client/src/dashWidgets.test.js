import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveWidgets, moveWidget, arrayMove, slotFor, DEFAULT_WIDGETS, WIDGET_CATALOG } from './dashWidgets.js';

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

test('dragging: the widget lands in the slot its middle has reached', () => {
  const rects = [{ top: 0, height: 60 }, { top: 60, height: 60 }, { top: 120, height: 80 }, { top: 200, height: 60 }];
  assert.equal(slotFor(rects, 0, 0), 0, 'not moved');
  assert.equal(slotFor(rects, 0, 40), 0, 'not far enough to pass the next row\'s middle');
  assert.equal(slotFor(rects, 0, 61), 1, 'middle is now past row 1\'s middle');
  assert.equal(slotFor(rects, 0, 300), 3, 'dragged to the bottom');
  assert.equal(slotFor(rects, 3, -300), 0, 'dragged to the top');
  assert.equal(slotFor(rects, 3, -70), 2);
  assert.equal(slotFor(rects, 2, 0), 2, 'untouched rows keep their slot');
  const l = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }];
  assert.deepEqual(keys(arrayMove(l, 0, 2)), ['b', 'c', 'a', 'd']);
  assert.deepEqual(keys(arrayMove(l, 3, 1)), ['a', 'd', 'b', 'c']);
  assert.equal(arrayMove(l, 1, 1), l);
  assert.equal(arrayMove(l, 1, 9), l);
});
