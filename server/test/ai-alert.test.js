// The owner is emailed when the AI account runs out of credit: once, not once per failed read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(os.tmpdir(), `aia-${Date.now()}.db`);
process.env.JWT_SECRET = 'test-secret-not-real-0123456789';
process.env.ADMIN_EMAILS = 'boss@example.com, second@example.com';
const { notifyOutOfCredit, setAlertMailer, isOutOfCredit } = await import('../src/lib/aiAlert.js');

test('recognises an out-of-credit error from the provider, and nothing else', () => {
  assert.equal(isOutOfCredit({ status: 400, message: 'Your credit balance is too low to access the Anthropic API.' }), true);
  assert.equal(isOutOfCredit({ status: 400, message: 'Please go to Plans & Billing to upgrade or purchase credits' }), true);
  assert.equal(isOutOfCredit({ status: 402, message: 'x' }), true);
  assert.equal(isOutOfCredit({ status: 400, message: 'prompt is too long' }), false);
  assert.equal(isOutOfCredit({ status: 429, message: 'rate limit' }), false);
  assert.equal(isOutOfCredit({ status: 401, message: 'invalid x-api-key' }), false);
});

test('one email to each owner address, then nothing for 12 hours', async () => {
  const sent = [];
  setAlertMailer(async (m) => { sent.push(m); return { delivered: true }; });
  const t0 = Date.parse('2026-12-10T12:00:00Z');
  assert.equal(await notifyOutOfCredit(t0), true);
  assert.deepEqual(sent.map((m) => m.to), ['boss@example.com', 'second@example.com']);
  assert.match(sent[0].subject, /out of credit/);
  assert.match(sent[0].text, /console\.anthropic\.com\/settings\/billing/);
  assert.match(sent[0].html, /auto-reload/);
  assert.equal(await notifyOutOfCredit(t0 + 60_000), false, 'a minute later: not again');
  assert.equal(await notifyOutOfCredit(t0 + 11 * 3600_000), false, 'eleven hours later: still not');
  assert.equal(sent.length, 2);
  assert.equal(await notifyOutOfCredit(t0 + 12.5 * 3600_000), true, 'after 12 hours it tells you again if still broken');
  assert.equal(sent.length, 4);
});

test('if the email could not be delivered it tries again soon, not 12 hours later', async () => {
  const sent = [];
  setAlertMailer(async (m) => { sent.push(m); return { delivered: false }; });
  const base = Date.parse('2027-03-01T09:00:00Z');
  await notifyOutOfCredit(base, { emailOn: true });
  assert.equal(sent.length, 2);
  assert.equal(await notifyOutOfCredit(base + 60_000, { emailOn: true }), false, 'not within 10 minutes');
  await notifyOutOfCredit(base + 11 * 60_000, { emailOn: true });
  assert.equal(sent.length, 4, 'but it tries again after ten minutes');
});

test('a real out-of-credit answer from the AI during a scan triggers the alert', async () => {
  const http = await import('node:http');
  const { spawn } = await import('node:child_process');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'aia2-'));
  const PORT = 7400 + Math.floor(Math.random() * 200), FAKE = PORT + 250;
  const fake = http.createServer((req, res) => { req.resume(); req.on('end', () => {
    res.statusCode = 400; res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.' } }));
  }); });
  await new Promise((r) => fake.listen(FAKE, '127.0.0.1', r));
  const dbPath = path.join(dir, 'a.db');
  const server = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: String(PORT), DB_PATH: dbPath, ADMIN_EMAILS: 'boss@example.com', NODE_ENV: 'development', ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: `http://127.0.0.1:${FAKE}` }, stdio: 'ignore' });
  try {
    const BASE = `http://127.0.0.1:${PORT}`;
    for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
    const reg = await (await fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'u@example.com', username: 'scanner', password: 'correct-horse-9' }) })).json();
    const scan = await fetch(BASE + '/api/bets/scan', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${reg.token}` }, body: JSON.stringify({ image: Buffer.from('x').toString('base64'), mediaType: 'image/jpeg' }) });
    const body = await scan.json();
    assert.match(body.error, /out of credit/, 'the user is told, as before');
    const Database = (await import('better-sqlite3')).default;
    let stamp = 0;
    for (let i = 0; i < 40 && !stamp; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const d = new Database(dbPath, { readonly: true });
      stamp = Number(d.prepare("SELECT value FROM app_kv WHERE key = 'ai_credit_alert_sent'").get()?.value) || 0;
      d.close();
    }
    assert.ok(stamp > 0, 'the owner alert was attempted (no mail server here, so it is logged)');
  } finally { server.kill(); fake.close(); rmSync(dir, { recursive: true, force: true }); }
});
