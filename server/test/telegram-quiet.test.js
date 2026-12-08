import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { settlePayout } from '../src/lib/settle.js';

process.env.DB_PATH = path.join(os.tmpdir(), `tgq-${Date.now()}.db`);
process.env.JWT_SECRET = 'test-secret-not-real-0123456789';
process.env.TELEGRAM_QUIET_HOURS = '22-8';
process.env.TELEGRAM_TZ = 'Europe/London';
const { quietNow } = await import('../src/lib/telegramBot.js');

test('no reminders overnight (22:00 to 08:00 UK time)', () => {
  const at = (iso) => quietNow(Date.parse(iso));
  assert.equal(at('2026-12-08T23:30:00Z'), true);
  assert.equal(at('2026-12-09T03:00:00Z'), true);
  assert.equal(at('2026-12-09T07:59:00Z'), true);
  assert.equal(at('2026-12-09T08:00:00Z'), false);
  assert.equal(at('2026-12-08T12:00:00Z'), false);
  assert.equal(at('2026-12-08T21:59:00Z'), false);
  // In summer the UK is an hour ahead of UTC: 21:30Z is 22:30 BST, so quiet.
  assert.equal(at('2026-07-08T21:30:00Z'), true);
  assert.equal(at('2026-07-08T20:30:00Z'), false);
});

test('settling from Telegram gives the same returns as the app', () => {
  assert.equal(settlePayout({ stake: 10, odds: 2.1 }, 'won'), 21);
  assert.equal(settlePayout({ stake: 10, odds: 2.1 }, 'lost'), 0);
  assert.equal(settlePayout({ stake: 10, odds: 2.1 }, 'void'), 10);
  assert.equal(settlePayout({ stake: 10, odds: 2, boost: 0.25 }, 'won'), 22.5, 'a boost lifts the profit, not the stake');
  // Each-way: £5 each way (stake 10 total) at 5.0, 1/4 odds, 3 places
  const ew = { stake: 10, odds: 5, each_way: 1, ew_fraction: '1/4', ew_places: 3 };
  assert.equal(settlePayout(ew, 'won'), 35, 'win part 25 + place part 10');
  assert.equal(settlePayout(ew, 'placed'), 10);
  assert.equal(settlePayout(ew, 'lost'), 0);
});
