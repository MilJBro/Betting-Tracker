// Settle reminders through the bot: a tracked bet that's still open gets Won/Lost/Void buttons.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 7400 + Math.floor(Math.random() * 200);
const FAKE = PORT + 300;
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-tgs-'));
const SECRET = 'settle-secret';
const calls = [];
let msgId = 500; let fake, server;

before(async () => {
  fake = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      const send = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
      if (req.url.startsWith('/v1/messages')) {
        const out = JSON.stringify({ selection: 'Arsenal to win', event: 'Arsenal v Chelsea', sport: 'Football', bet_type: 'Single', parts: [{ type: 'single', odds: 2.1, event: 'Arsenal v Chelsea', sport: 'Football', selections: ['Arsenal to win'] }], odds: 2.1, confidence: 0.9 });
        return send({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: out }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
      }
      const method = req.url.match(/^\/bottok\/(\w+)/)?.[1];
      calls.push({ method, ...(body ? JSON.parse(body) : {}) });
      if (method === 'getMe') return send({ ok: true, result: { username: 'BetbooksTestBot' } });
      if (method === 'sendMessage') return send({ ok: true, result: { message_id: ++msgId } });
      send({ ok: true, result: true });
    });
  });
  await new Promise((r) => fake.listen(FAKE, '127.0.0.1', r));
  server = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 's.db'), JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development',
      TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_API_BASE: `http://127.0.0.1:${FAKE}`, TELEGRAM_WEBHOOK_SECRET: SECRET,
      TELEGRAM_TIP_TTL_HOURS: '5', TELEGRAM_SWEEP_MS: '300',
      TELEGRAM_REMIND_FIRST_HOURS: '0.0006', TELEGRAM_REMIND_REPEAT_HOURS: '0.0012', TELEGRAM_QUIET_HOURS: '0-0',
      ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: `http://127.0.0.1:${FAKE}` },
    stdio: 'ignore',
  });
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
const press = (chat, data) => ({ callback_query: { id: 'cb' + upd, data, message: { chat: { id: chat }, message_id: 1 } } });
const waitFor = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };
const reminders = (chat, from = 0) => calls.slice(from).filter((c) => c.method === 'sendMessage' && c.chat_id === String(chat) && /Settle this bet\?/.test(c.text || ''));
const reg = async (n) => (await call('/api/auth/register', { method: 'POST', body: { email: `${n}@example.com`, username: n, password: 'correct-horse-9' } })).j;
async function linked(name, chat, { reminders = true } = {}) {
  const u = await reg(name);
  await call('/api/settings', { method: 'PUT', token: u.token, body: { defaults: { stake: 10 } } });
  const link = (await call('/api/telegram/link', { method: 'POST', token: u.token })).j;
  await hook(msg(chat, { text: `/start ${link.url.split('start=')[1]}` }));
  assert.ok(await waitFor(() => calls.find((c) => c.chat_id === String(chat) && /Connected/.test(c.text || ''))));
  await call('/api/telegram/auto', { method: 'POST', token: u.token, body: { on: false } }); // these tests use the ask-first flow
  if (reminders) await call('/api/telegram/reminders', { method: 'POST', token: u.token, body: { on: true } }); // they're opt-in; most tests here are about them
  return u;
}
const trackedBet = async (u, chat) => {
  const from = calls.length;
  await hook(msg(chat, { text: 'Arsenal to win at 2.1' }));
  const p = await waitFor(() => calls.slice(from).find((c) => c.method === 'sendMessage' && c.chat_id === String(chat) && c.reply_markup && /Track this bet/.test(c.text)));
  await hook(press(chat, p.reply_markup.inline_keyboard[0][0].callback_data));
  return waitFor(async () => (await call('/api/bets', { token: u.token })).j.bets[0]);
};

test('a tracked bet that is still open gets a reminder; Not yet snoozes, Won settles it with the right return', async () => {
  const u = await linked('settler', 700);
  const bet = await trackedBet(u, 700);
  const r1 = await waitFor(() => reminders(700)[0]);
  assert.ok(r1, 'a settle reminder arrives');
  assert.match(r1.text, /Arsenal to win/); assert.match(r1.text, /Odds 2\.1/); assert.match(r1.text, /Stake £10\.00/);
  const buttons = r1.reply_markup.inline_keyboard.flat().map((b) => b.text.replace(/^\S+\s/, ''));
  assert.deepEqual(buttons, ['Won', 'Lost', 'Void', 'Not yet']);
  assert.equal(r1.reply_markup.inline_keyboard.flat()[0].callback_data, `s:w:${bet.id}`);

  await hook(press(700, `s:n:${bet.id}`)); // not yet
  assert.ok(await waitFor(() => calls.find((c) => c.method === 'editMessageText' && /Still open/.test(c.text))));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets[0].status, 'pending');
  const r2 = await waitFor(() => reminders(700)[1], 8000);
  assert.ok(r2, 'asked again after the repeat gap');

  await hook(press(700, `s:w:${bet.id}`));
  const done = await waitFor(async () => { const b = (await call('/api/bets', { token: u.token })).j.bets[0]; return b.status === 'won' ? b : null; });
  assert.equal(done.payout, 21); // £10 at 2.1
  assert.ok(await waitFor(() => calls.find((c) => c.method === 'editMessageText' && /Marked won/.test(c.text) && /Profit £11\.00/.test(c.text))));

  await hook(press(700, `s:l:${bet.id}`)); // pressing again changes nothing
  await new Promise((r) => setTimeout(r, 400));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets[0].status, 'won');
  assert.ok(calls.find((c) => c.method === 'answerCallbackQuery' && /Already settled/.test(c.text || '')));
  const n = reminders(700).length;
  await new Promise((r) => setTimeout(r, 1800));
  assert.equal(reminders(700).length, n, 'no more reminders once it is settled');
});

test('each-way gets a Placed button; Lost and Void work; other chats and settled-in-app bets are safe', async () => {
  const u = await linked('ewer', 710);
  const mk = async (b) => (await call('/api/bets', { method: 'POST', token: u.token, body: { stake: 10, status: 'pending', tags: ['telegram'], ...b } })).j.bet;
  const ew = await mk({ selection: 'Horse A', odds: 5, each_way: true, ew_fraction: '1/4', ew_places: 3 });
  const r = await waitFor(() => reminders(710).find((c) => c.reply_markup.inline_keyboard.flat().some((b) => b.callback_data === `s:w:${ew.id}`)));
  assert.ok(r.reply_markup.inline_keyboard.flat().some((b) => b.callback_data === `s:p:${ew.id}`), 'Placed offered for each-way');

  await hook(press(999, `s:w:${ew.id}`)); // someone else's chat
  await new Promise((r2) => setTimeout(r2, 300));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.find((b) => b.id === ew.id).status, 'pending');
  await hook(press(710, `s:p:${ew.id}`));
  const placed = await waitFor(async () => { const b = (await call('/api/bets', { token: u.token })).j.bets.find((x) => x.id === ew.id); return b.status === 'placed' ? b : null; });
  assert.equal(placed.payout, 10, '£5 place part at 1/4 odds of 5 returns £10');

  const lost = await mk({ selection: 'Horse B', odds: 3 });
  const voided = await mk({ selection: 'Horse C', odds: 3 });
  await waitFor(() => reminders(710).find((c) => c.reply_markup.inline_keyboard.flat().some((b) => b.callback_data === `s:l:${lost.id}`)));
  await hook(press(710, `s:l:${lost.id}`)); await hook(press(710, `s:v:${voided.id}`));
  await waitFor(async () => (await call('/api/bets', { token: u.token })).j.bets.filter((b) => b.status !== 'pending').length >= 3);
  const bets = (await call('/api/bets', { token: u.token })).j.bets;
  assert.equal(bets.find((b) => b.id === lost.id).status, 'lost'); assert.equal(bets.find((b) => b.id === lost.id).payout, 0);
  assert.equal(bets.find((b) => b.id === voided.id).status, 'void'); assert.equal(bets.find((b) => b.id === voided.id).payout, 10);

  // A bet settled in the app is not nagged about (and an old button says so)
  const inApp = await mk({ selection: 'Horse D', odds: 2 });
  await call(`/api/bets/${inApp.id}`, { method: 'PUT', token: u.token, body: { status: 'lost', payout: 0 } });
  await hook(press(710, `s:w:${inApp.id}`));
  await new Promise((r2) => setTimeout(r2, 300));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.find((b) => b.id === inApp.id).status, 'lost');
});

test('/reminders off stops them; bets not tracked from Telegram are left alone', async () => {
  const u = await linked('quiet', 720);
  assert.equal((await call('/api/telegram/status', { token: u.token })).j.reminders, true);
  await hook(msg(720, { text: '/reminders off' }));
  assert.ok(await waitFor(() => calls.find((c) => c.chat_id === '720' && /reminders are off/.test(c.text || ''))));
  assert.equal((await call('/api/telegram/status', { token: u.token })).j.reminders, false);
  const tg = (await call('/api/bets', { method: 'POST', token: u.token, body: { selection: 'Tracked', odds: 2, stake: 5, tags: ['telegram'] } })).j.bet;
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(reminders(720).length, 0, 'off means off');
  assert.equal((await call('/api/telegram/reminders', { method: 'POST', token: u.token, body: { on: true } })).j.reminders, true);
  assert.ok(await waitFor(() => reminders(720)[0]), 'back on, the reminder comes');

  const u2 = await linked('manual', 730);
  await call('/api/bets', { method: 'POST', token: u2.token, body: { selection: 'Typed in the app', odds: 2, stake: 5 } });
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(reminders(730).length, 0, 'only bets tracked from Telegram get reminders');
  void tg;
});

test('a bet tracked without odds is not sent for settling until the odds are added in the app', async () => {
  const u = await linked('oddless', 740);
  const bet = (await call('/api/bets', { method: 'POST', token: u.token, body: { selection: 'No price yet', odds: 0, stake: 5, tags: ['telegram'] } })).j.bet;
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(reminders(740).length, 0, 'nothing to settle without odds');
  await call(`/api/bets/${bet.id}`, { method: 'PUT', token: u.token, body: { odds: 3 } });
  const r = await waitFor(() => reminders(740)[0]);
  assert.ok(r, 'once the odds are in, the reminder comes');
  await hook(press(740, `s:w:${bet.id}`));
  const won = await waitFor(async () => { const b = (await call('/api/bets', { token: u.token })).j.bets[0]; return b.status === 'won' ? b : null; });
  assert.equal(won.payout, 15);
});

test('settle reminders are off by default: a bet left open in the app is never nagged about', async () => {
  const u = await linked('nonag', 750, { reminders: false });
  assert.equal((await call('/api/telegram/status', { token: u.token })).j.reminders, false);
  await call('/api/bets', { method: 'POST', token: u.token, body: { selection: 'Still open', odds: 2, stake: 5, tags: ['telegram'] } });
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(reminders(750).length, 0, 'no reminder unless they turn them on');
});

test('free accounts get 5 Telegram tip reads a month, separate from Scan a bet; Pro is unlimited', async () => {
  const u = await linked('limited', 760);
  const sendTip = async (n) => {
    const from = calls.length;
    await hook(msg(760, { text: `Arsenal to win at 2.1 #${n}` }));
    await waitFor(() => calls.slice(from).find((c) => c.method === 'sendMessage' && c.chat_id === '760' && (c.reply_markup || /free tip reads|free tip read left|last free tip read/.test(c.text || ''))));
    return calls.slice(from).filter((c) => c.method === 'sendMessage' && c.chat_id === '760').map((c) => c.text || '').join('\n');
  };
  const welcome = calls.find((c) => c.chat_id === '760' && /Connected/.test(c.text || ''));
  assert.match(welcome.text, /Free accounts get 5 tip reads a month/, 'the welcome says what free includes');

  const seen = [];
  for (let n = 1; n <= 5; n++) seen.push(await sendTip(n));
  assert.match(seen[3], /1 free tip read left this month/, 'a heads-up at 1 left');
  assert.match(seen[4], /last free tip read this month/, 'and at the last one');
  assert.match(seen[4], /come back on \d+ \w+/, 'with the date the free reads return');
  assert.match(seen[4], /Go Pro for unlimited: http/, 'a plain link when the site address is not https (no button)');
  const blocked = await sendTip(6);
  assert.match(blocked, /used your 5 free tip reads/);
  assert.match(blocked, /\/pricing/);

  const plan = (await call('/api/plan', { token: u.token })).j;
  assert.equal(plan.telegram.used, 5);
  assert.equal(plan.telegram.remaining, 0);
  assert.equal(plan.scans.used, 0, 'Scan a bet still has all of its own allowance');
  assert.equal((await call('/api/telegram/status', { token: u.token })).j.allowance.remaining, 0);

  // Going Pro lifts it straight away.
  await call('/api/plan/dev-set', { method: 'POST', token: u.token, body: { plan: 'pro' } });
  const after = await sendTip(7);
  assert.doesNotMatch(after, /used your 5 free/);
  assert.ok(/Track this bet/.test(after), 'tip read normally');
});
