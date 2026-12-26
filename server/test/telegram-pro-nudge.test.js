// The Pro nudge in the Telegram bot, as a free account's tip reads run out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'betbooks-tgnudge-')), 't.db');
process.env.JWT_SECRET = 'test-secret-not-real-0123456789';
process.env.APP_URL = 'https://betbooks.example';
const { proNudge, nextResetLabel } = await import('../src/lib/telegramBot.js');

test('the reset date is the first of next month, including across the new year', () => {
  assert.equal(nextResetLabel(new Date('2026-12-13T10:00:00Z')), '1 January');
  assert.equal(nextResetLabel(new Date('2026-12-31T23:59:00Z')), '1 January');
  assert.equal(nextResetLabel(new Date('2027-01-01T00:00:00Z')), '1 February');
  assert.equal(nextResetLabel(new Date('2026-02-10T00:00:00Z')), '1 March');
});

test('1 left, the last one, and blocked: each says when reads come back and offers a See Pro button', () => {
  const now = new Date('2026-12-13T10:00:00Z');
  const one = proNudge('one-left', now);
  assert.match(one.text, /1 free tip read left this month/);
  assert.match(one.text, /come back on 1 January/);
  const last = proNudge('last', now);
  assert.match(last.text, /last free tip read this month \(5 of 5\)/);
  const blocked = proNudge('blocked', now);
  assert.match(blocked.text, /used your 5 free tip reads/);
  for (const n of [one, last, blocked]) {
    assert.deepEqual(n.extra, { reply_markup: { inline_keyboard: [[{ text: 'See Pro', url: 'https://betbooks.example/pricing' }]] } });
    assert.ok(!n.text.includes('https://'), 'the button carries the link, not the text');
  }
});
