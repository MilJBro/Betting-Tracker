// The owner's email screen and the public unsubscribe link, end to end.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import Database from 'better-sqlite3';

let PORT = 6900 + Math.floor(Math.random() * 200);
let BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-mail-'));
const dbPath = join(dir, 'm.db');
const SECRET = 'test-secret-not-real-0123456789';
let server; let deadSmtp;
const call = async (path, { method = 'GET', body, token, raw } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && method !== 'GET' ? JSON.stringify(body) : undefined });
  return { s: r.status, j: raw ? null : await r.json().catch(() => ({})), t: raw ? await r.text() : '' };
};
const reg = async (n) => (await call('/api/auth/register', { method: 'POST', body: { email: `${n}@example.com`, username: n, password: 'correct-horse-9' } })).j;
const start = async (env) => {
  PORT += 1; BASE = `http://127.0.0.1:${PORT}`;
  server = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: String(PORT), DB_PATH: dbPath, ADMIN_EMAILS: 'owner@example.com', JWT_SECRET: SECRET, APP_URL: BASE, NODE_ENV: 'development', ...env }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
};
after(() => { server?.kill(); deadSmtp?.close(); rmSync(dir, { recursive: true, force: true }); });

test('without mail set up the owner gets a clear message and nothing is sent', async () => {
  await start({ SMTP_HOST: '' });
  const owner = (await reg('owner')).token; await reg('one'); const two = await reg('two');
  const body = { subject: 'Hi', message: 'Hello {{name}}' };
  try {
  assert.equal((await call('/api/admin/email/test', { method: 'POST', token: owner, body })).s, 400);
  const r = await call('/api/admin/email/send', { method: 'POST', token: owner, body: { ...body, confirm: 'SEND' } });
  assert.equal(r.s, 400); assert.match(r.j.error, /isn.t set up/);
  assert.equal((await call('/api/admin/email/audience', { token: owner })).j.recipients, 3);
  // normal users can't touch any of it
  for (const [m, p] of [['GET', '/api/admin/email/audience'], ['POST', '/api/admin/email/test'], ['POST', '/api/admin/email/send'], ['GET', '/api/admin/email/status']]) {
    assert.equal((await call(p, { method: m, token: two.token, body })).s, 403, `${m} ${p}`);
  }
  } finally { server.kill(); await new Promise((r) => setTimeout(r, 300)); }
});

test('with mail set up: needs the SEND word, respects the daily cap, and leaves out people who unsubscribed', async () => {
  // A stand-in mail server that hangs up straight away, so every send fails fast and nothing leaves the machine.
  deadSmtp = net.createServer((sock) => sock.destroy());
  await new Promise((r) => deadSmtp.listen(0, '127.0.0.1', r));
  await start({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(deadSmtp.address().port), MAIL_DAILY_CAP: '2' });
  const owner = (await call('/api/auth/login', { method: 'POST', body: { email: 'owner@example.com', password: 'correct-horse-9' } })).j.token;
  const body = { subject: 'Hi', message: 'Hello' };
  assert.equal((await call('/api/admin/email/send', { method: 'POST', token: owner, body })).s, 400, 'no confirm word');
  assert.equal((await call('/api/admin/email/send', { method: 'POST', token: owner, body: { ...body, confirm: 'nope' } })).s, 400);
  const over = await call('/api/admin/email/send', { method: 'POST', token: owner, body: { ...body, confirm: 'SEND' } });
  assert.match(over.j.error, /over the daily limit of 2/, '3 people, cap 2');
  assert.equal((await call('/api/admin/email/test', { method: 'POST', token: owner, body })).s, 502, 'a test that cannot be delivered says so');

  // one person switches tips off in their account: they drop out of the audience
  const one = (await call('/api/auth/login', { method: 'POST', body: { email: 'one@example.com', password: 'correct-horse-9' } })).j.token;
  assert.equal((await call('/api/auth/email-prefs', { token: one })).j.tips, true);
  await call('/api/auth/email-prefs', { method: 'PUT', token: one, body: { tips: false } });
  assert.equal((await call('/api/auth/email-prefs', { token: one })).j.tips, false);
  assert.equal((await call('/api/admin/email/audience', { token: owner })).j.recipients, 2);
});

test('the unsubscribe link works with no sign-in, rejects a forged link, and is one-click for mail apps', async () => {
  const db = new Database(dbPath);
  const two = db.prepare("SELECT id FROM users WHERE username = 'two'").get().id;
  const { createHmac } = await import('node:crypto');
  const tok = (id) => createHmac('sha256', SECRET).update(`unsub:${id}`).digest('hex').slice(0, 32);
  const optout = () => db.prepare('SELECT email_optout o FROM users WHERE id = ?').get(two).o;

  const bad = await call(`/api/unsubscribe?u=${two}&t=${'0'.repeat(32)}`, { raw: true });
  assert.equal(bad.s, 400); assert.equal(optout(), 0, 'a forged link changes nothing');
  const ok = await call(`/api/unsubscribe?u=${two}&t=${tok(two)}`, { raw: true });
  assert.equal(ok.s, 200); assert.match(ok.t, /unsubscribed/i); assert.equal(optout(), 1);
  // the one-click button in mail apps POSTs to the same address
  db.prepare('UPDATE users SET email_optout = 0 WHERE id = ?').run(two);
  const post = await call(`/api/unsubscribe?u=${two}&t=${tok(two)}`, { method: 'POST', raw: true });
  assert.equal(post.s, 200); assert.equal(optout(), 1);
  db.close();
});
