import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

// A new version going live stops the old server. A tip the bot is in the middle of answering must be
// finished first: Telegram was already told "got it", so it would never send that message again.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('a restart waits for the tip being answered, then exits', async () => {
  const got = [];
  const fake = http.createServer((req, res) => {
    let b = ''; req.on('data', (d) => (b += d));
    req.on('end', async () => {
      if (/sendMessage/.test(req.url)) { await sleep(1500); got.push(b); } // a slow answer
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, result: { message_id: 1 } }));
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const fakePort = fake.address().port;
  const port = 4800 + Math.floor(Math.random() * 150);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-'));
  const srv = spawn('node', ['src/index.js'], {
    cwd: path.resolve(import.meta.dirname, '..'), stdio: 'ignore',
    env: { ...process.env, PORT: String(port), DB_PATH: path.join(dir, 't.db'), JWT_SECRET: 'a'.repeat(48), NODE_ENV: 'production', HTTPS_PROXY: '',
      TELEGRAM_BOT_TOKEN: '123:dummy', TELEGRAM_API_BASE: `http://127.0.0.1:${fakePort}`, TELEGRAM_WEBHOOK_SECRET: 's' },
  });
  let exited = false; srv.on('exit', () => { exited = true; });
  try {
    for (let i = 0; i < 40; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) break; } catch {} await sleep(250); }
    // Someone not linked says hi: the bot answers with its (slow) help message.
    await fetch(`http://127.0.0.1:${port}/api/telegram/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': 's' },
      body: JSON.stringify({ update_id: 1, message: { message_id: 1, from: { id: 77 }, chat: { id: 77, type: 'private' }, text: '/start' } }) });
    await sleep(300);
    srv.kill('SIGTERM');
    await sleep(500);
    assert.equal(exited, false, 'still running while the answer is being sent');
    for (let i = 0; i < 40 && !exited; i++) await sleep(150);
    assert.equal(exited, true, 'exits once the answer is done');
    assert.equal(got.length >= 1, true, 'the answer was delivered before it stopped');
  } finally { if (!exited) srv.kill('SIGKILL'); fake.close(); }
});
