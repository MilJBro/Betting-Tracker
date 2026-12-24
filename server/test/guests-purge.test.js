import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'betbooks-purge-')), 'p.db');
process.env.JWT_SECRET = 'test-secret-not-real-0123456789';
const { db } = await import('../src/lib/db.js');
const { purgeStaleGuests, usernameFromEmail } = await import('../src/lib/guests.js');

const DAY = 86400000;
const NOW = Date.parse('2026-12-24T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const user = (id, ageDays, guest) => db.prepare('INSERT INTO users (id, email, username, password, created_at, is_guest) VALUES (?, ?, ?, ?, ?, ?)').run(id, `${id}@${guest ? 'guest.invalid' : 'example.com'}`, id, 'x', iso(NOW - ageDays * DAY), guest ? 1 : 0);
const bet = (id, uid) => db.prepare("INSERT INTO bets (id, user_id, placed_at, selection, odds, stake, status, created_at, updated_at) VALUES (?, ?, '2026-12-01', 'S', 2, 10, 'pending', ?, ?)").run(id, uid, iso(NOW), iso(NOW));

test('old guests with no bets are cleared; guests with bets, new guests and real accounts stay', () => {
  user('old-empty', 40, true);
  user('old-with-bet', 40, true); bet('b1', 'old-with-bet');
  user('new-empty', 3, true);
  user('old-member', 400, false);
  assert.equal(purgeStaleGuests(NOW), 1);
  const left = db.prepare('SELECT id FROM users ORDER BY id').all().map((r) => r.id);
  assert.deepEqual(left, ['new-empty', 'old-member', 'old-with-bet']);
  assert.equal(purgeStaleGuests(NOW), 0);
});

test('the display name drawn from an email is always valid', () => {
  assert.equal(usernameFromEmail('miles.brown@outlook.com'), 'miles.brown');
  assert.equal(usernameFromEmail('a@b.com'), 'Punter');
  assert.equal(usernameFromEmail('x'.repeat(80) + '@b.com').length, 40);
});
