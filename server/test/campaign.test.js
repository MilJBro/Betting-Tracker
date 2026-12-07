import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(os.tmpdir(), `campaign-${Date.now()}.db`);
process.env.JWT_SECRET = 'test-secret-not-real-0123456789';
process.env.APP_URL = 'https://betbooks.example';

const { db } = await import('../src/lib/db.js');
const c = await import('../src/lib/campaign.js');

const add = (id, email, username, optout = 0) =>
  db.prepare('INSERT INTO users (id,email,username,password,created_at,email_optout) VALUES (?,?,?,?,?,?)').run(id, email, username, 'x', `2026-01-0${id.length}`, optout);
add('a', 'a@example.com', 'Alex.Smith'); add('bb', 'b@example.com', 'bea'); add('ccc', 'c@example.com', 'cal', 1);

test('unsubscribe links are signed: the right one works, forged or altered ones do not', () => {
  const url = new URL(c.unsubscribeUrl('a'));
  const u = url.searchParams.get('u'); const t = url.searchParams.get('t');
  assert.equal(c.verifyUnsubscribe(u, t), true);
  assert.equal(c.verifyUnsubscribe('bb', t), false, 'a token for one person is useless for another');
  assert.equal(c.verifyUnsubscribe(u, t.slice(0, -1) + (t.endsWith('0') ? '1' : '0')), false);
  assert.equal(c.verifyUnsubscribe(u, ''), false);
  assert.equal(c.verifyUnsubscribe(undefined, undefined), false);
});

test('the email is personal, safe, and carries an unsubscribe link and header', () => {
  const user = { id: 'a', email: 'a@example.com', username: 'Alex.Smith' };
  const m = c.campaignEmail({ user, subject: 'Hello <b>there</b>', message: 'Hi {{name}},\n\nCatch up on <script>x</script> your bets.\n\nSecond line' });
  assert.match(m.text, /Hi Alex,/);
  assert.ok(m.text.includes(c.unsubscribeUrl('a')), 'text has the unsubscribe link');
  assert.ok(m.html.includes(c.unsubscribeUrl('a').replace(/&/g, '&amp;')), 'html has the unsubscribe link');
  assert.ok(!m.html.includes('<script>') && !m.html.includes('<b>there</b>'), 'owner-typed markup is escaped');
  assert.match(m.html, /gamble responsibly/i);
  assert.match(m.headers['List-Unsubscribe'], /api\/unsubscribe\?u=a&t=/);
  assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.equal(c.firstName(''), 'there');
});

test('only people who have not unsubscribed are emailed, and a failure does not stop the rest', async () => {
  assert.deepEqual(c.recipients().map((r) => r.id), ['a', 'bb']);
  assert.equal(c.optedOutCount(), 1);
  const got = [];
  const send = async (mail) => { got.push(mail.to); return { delivered: mail.to !== 'a@example.com' }; };
  const r = await c.runCampaign({ subject: 'S', message: 'M', send, delayMs: 0 });
  assert.equal(r.total, 2);
  // a second send cannot start while the first is still going
  await assert.rejects(() => c.runCampaign({ subject: 'S', message: 'M', send, delayMs: 0 }), /already in progress/);
  for (let i = 0; i < 50 && c.jobStatus().running; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(got, ['a@example.com', 'b@example.com']);
  assert.deepEqual([c.jobStatus().sent, c.jobStatus().failed, c.jobStatus().running], [1, 1, false]);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM email_sends').get().n, 1, 'only the delivered one is recorded');
});
