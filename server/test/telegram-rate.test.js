// The per-chat speed limit: said once, with a wait time, and bigger for Pro and the owner.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8200 + Math.floor(Math.random() * 100);
const FAKE = PORT + 120;
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'bt-rate-'));
const SECRET = 'rate-secret';
const calls = [];
let msgId = 10, fake, server;
const bet = { selection: 'Arsenal to win', event: 'Arsenal v Chelsea', sport: 'Football', bet_type: 'Single', parts: [{ type: 'single', odds: 2.1, selections: ['Arsenal to win'] }], odds: 2.1, stake_units: 1, status: 'pending' };

before(async () => {
  fake = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      const send = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
      if (req.url.startsWith('/v1/messages')) return send({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: JSON.stringify({ bets: [bet], confidence: 0.9 }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
      const method = req.url.match(/^\/bottok\/(\w+)/)?.[1];
      calls.push({ method, ...(body ? JSON.parse(body) : {}) });
      if (method === 'getMe') return send({ ok: true, result: { username: 'BetbooksTestBot' } });
      if (method === 'sendMessage') { const id = ++msgId; calls[calls.length - 1].id = id; return send({ ok: true, result: { message_id: id } }); }
      send({ ok: true, result: true });
    });
  });
  await new Promise((r) => fake.listen(FAKE, '127.0.0.1', r));
  server = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 'r.db'), JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development',
    ADMIN_EMAILS: 'owner@example.com', TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_API_BASE: `http://127.0.0.1:${FAKE}`, TELEGRAM_WEBHOOK_SECRET: SECRET, TELEGRAM_TIPS_PER_HOUR: '3', TELEGRAM_SWEEP_MS: '60000',
    ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: `http://127.0.0.1:${FAKE}` }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
});
after(() => { server?.kill(); fake?.close(); rmSync(dir, { recursive: true, force: true }); });

const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
let upd = 1;
const hook = (u) => fetch(BASE + '/api/telegram/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': SECRET }, body: JSON.stringify({ update_id: upd++, ...u }) });
const msg = (chat, extra) => ({ message: { chat: { id: chat, type: 'private' }, from: { id: chat, first_name: 'Sam' }, ...extra } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function linked(name, chat, plan) {
  const u = (await call('/api/auth/register', { method: 'POST', body: { email: `${name}@example.com`, username: name, password: 'correct-horse-9' } })).j;
  if (plan) await call('/api/plan/dev-set', { method: 'POST', token: u.token, body: { plan } });
  const link = (await call('/api/telegram/link', { method: 'POST', token: u.token })).j;
  await hook(msg(chat, { text: `/start ${link.url.split('start=')[1]}` })); await wait(300);
  return u;
}
const paused = (chat) => calls.filter((c) => c.method === 'sendMessage' && c.chat_id === String(chat) && /pausing for about/.test(c.text || ''));

test('past the hourly limit the bot says so once, with a wait time, not once per message', async () => {
  await linked('freebie', 900);
  for (let i = 0; i < 8; i++) { await hook(msg(900, { text: `Arsenal to win at 2.1 #${i}` })); await wait(120); }
  await wait(600);
  assert.equal(paused(900).length, 1, 'one pause message, however many tips are sent after it');
  assert.match(paused(900)[0].text, /about \d+ minutes?/);
});

test('Pro gets three times the allowance and the owner ten times', async () => {
  await linked('prouser', 901, 'pro');
  for (let i = 0; i < 8; i++) { await hook(msg(901, { text: `Arsenal to win at 2.1 #${i}` })); await wait(120); }
  await wait(600);
  assert.equal(paused(901).length, 0, '8 tips is under 3 x 3 = 9');
  await hook(msg(901, { text: 'Arsenal to win at 2.1 #8' })); await wait(120);
  await hook(msg(901, { text: 'Arsenal to win at 2.1 #9' })); await wait(500);
  assert.equal(paused(901).length, 1, 'the tenth is over the Pro allowance of 9');

  await linked('owner', 902);
  for (let i = 0; i < 12; i++) { await hook(msg(902, { text: `Arsenal to win at 2.1 #${i}` })); await wait(100); }
  await wait(600);
  assert.equal(paused(902).length, 0, 'the owner has ten times the free allowance (30 here)');
});
