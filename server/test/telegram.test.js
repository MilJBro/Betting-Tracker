// The Telegram bot: link an account, send a tip, answer Track this bet?, and what
// happens to tips nobody answers. Telegram and the AI are both faked by one local server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 7100 + Math.floor(Math.random() * 200);
const FAKE = PORT + 300;
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-tg-'));
const SECRET = 'test-webhook-secret';
const calls = []; // every Telegram API call the app made
const aiSeen = []; // what the AI was asked
let msgId = 100;
let fake, server;

const tipJson = (odds) => JSON.stringify({
  selection: 'Arsenal to win', event: 'Arsenal v Chelsea', sport: 'Football', bet_type: 'Single',
  parts: [{ type: 'single', odds, event: 'Arsenal v Chelsea', sport: 'Football', selections: ['Arsenal to win'] }],
  stake: 0, odds, status: 'pending', confidence: 0.9,
});

before(async () => {
  fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const send = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
      if (req.url.startsWith('/file/')) { res.setHeader('content-type', 'image/jpeg'); return res.end(Buffer.from('IMG:' + req.url)); }
      if (req.url.startsWith('/v1/messages')) {
        const j = JSON.parse(body || '{}');
        const parts = j.messages?.[0]?.content || [];
        const text = parts.filter((p) => p.type === 'text').map((p) => p.text).join(' ');
        aiSeen.push({ text, images: parts.filter((p) => p.type === 'image').length });
        // An album picture: answer with the bet that picture shows (the fake file bytes name the picture).
        const img = parts.find((p) => p.type === 'image');
        const which = img ? (Buffer.from(img.source.data, 'base64').toString().match(/alb(\d)/) || [])[1] : null;
        // A screenshot of someone's post on X: the tip is in the picture's own text, which the AI transcribes as post_text.
        if (img && /xpost/.test(Buffer.from(img.source.data, 'base64').toString())) {
          const bet = { selection: 'Haaland anytime goalscorer', event: 'Man City v Fulham', sport: 'Football', bet_type: 'Single', parts: [{ type: 'single', odds: 3, event: 'Man City v Fulham', sport: 'Football', selections: ['Haaland anytime goalscorer'] }], odds: 3, stake_units: 0, status: 'pending' };
          const post = 'Tipster ✅ @tipster · 2h\nHaaland anytime goalscorer 2/1\n+25% winnings boost\n1u\n♡ 214  ↻ 31';
          return send({ id: 'msg_x', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: JSON.stringify({ bets: [bet], confidence: 0.9, post_text: post }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
        }
        if (which) {
          const slips = {
            1: { selection: 'Luca Williams-Barnett Player 2+ Fouls Won / James Maddison Player 2+ Fouls Won', bet_type: 'Accumulator', odds: 2.59,
              parts: [{ type: 'single', odds: 0, event: 'Tottenham v Arsenal', sport: 'Football', selections: ['Luca Williams-Barnett Player 2+ Fouls Won'] }, { type: 'single', odds: 0, event: 'Tottenham v Arsenal', sport: 'Football', selections: ['James Maddison Player 2+ Fouls Won'] }] },
            2: { selection: 'James Maddison: 3+ Fouls Won / Luca Williams-Barnet: 3+ Fouls Won / Both Teams to Receive 2+ Cards', bet_type: 'Bet builder', odds: 10.25,
              parts: [{ type: 'builder', odds: 10.25, event: 'Tottenham v Arsenal', sport: 'Football', selections: ['James Maddison: 3+ Fouls Won', 'Luca Williams-Barnet: 3+ Fouls Won', 'Both Teams to Receive 2+ Cards'] }] },
            3: { selection: 'James Maddison: 4+ Fouls Won / Luca Williams-Barnet: 4+ Fouls Won / Tottenham Over 2 Cards / Arsenal Over 2 Cards', bet_type: 'Bet builder', odds: 0,
              parts: [{ type: 'builder', odds: 0, event: 'Tottenham v Arsenal', sport: 'Football', selections: ['James Maddison: 4+ Fouls Won', 'Luca Williams-Barnet: 4+ Fouls Won', 'Tottenham Over 2 Cards', 'Arsenal Over 2 Cards'] }] },
          };
          const one = { event: 'Tottenham v Arsenal', sport: 'Football', stake: 0, status: 'pending', ...slips[which] };
          return send({ id: 'msg_a', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: JSON.stringify({ bets: [one], confidence: 0.9 }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
        }
        if (/multi/i.test(text)) {
          const one = (sel, units) => ({ selection: sel, event: 'Barcelona v Man City', sport: 'Football', bet_type: 'Single', parts: [{ type: 'single', odds: 0, event: 'Barcelona v Man City', sport: 'Football', selections: [sel] }], odds: 0, stake: 0, stake_units: units });
          return send({ id: 'msg_m', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: JSON.stringify({ bets: [one('Haaland To Score in 90mins', 1.5), one('Haaland To Score a Brace', 0.25), one('Haaland Hat Trick', 0.1)], confidence: 0.9 }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
        }
        const out = /no bet here/i.test(text) ? JSON.stringify({ selection: '', parts: [], odds: 0, confidence: 0 })
          : /noodds/i.test(text) ? tipJson(0) : tipJson(2.1);
        return send({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: out }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
      }
      const m = req.url.match(/^\/bottok\/(\w+)/);
      const method = m?.[1];
      const payload = body ? JSON.parse(body) : {};
      calls.push({ method, ...payload });
      if (method === 'getMe') return send({ ok: true, result: { username: 'BetbooksTestBot' } });
      if (method === 'sendMessage') { const id = ++msgId; calls[calls.length - 1].id = id; return send({ ok: true, result: { message_id: id } }); }
      if (method === 'getFile') return send({ ok: true, result: { file_path: `photos/${payload.file_id}.jpg`, file_size: 8 } });
      send({ ok: true, result: true });
    });
  });
  await new Promise((r) => fake.listen(FAKE, '127.0.0.1', r));
  server = spawn(process.execPath, ['src/index.js'], {
    env: {
      ...process.env, PORT: String(PORT), DB_PATH: join(dir, 't.db'), JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development',
      TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_API_BASE: `http://127.0.0.1:${FAKE}`, TELEGRAM_WEBHOOK_SECRET: SECRET,
      TELEGRAM_TIP_TTL_HOURS: '0.001', TELEGRAM_SWEEP_MS: '400',
      ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: `http://127.0.0.1:${FAKE}`,
    },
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
const hook = (update, secret = SECRET) => fetch(BASE + '/api/telegram/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify({ update_id: upd++, ...update }) });
const msg = (chat, extra) => ({ message: { chat: { id: chat, type: 'private' }, from: { first_name: 'Sam' }, ...extra } });
const press = (chat, data) => ({ callback_query: { id: 'cb' + upd, data, message: { chat: { id: chat }, message_id: 1 } } });
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 40)); } return null; };
const lastPrompt = async (chat, from = 0) => waitFor(() => [...calls].slice(from).reverse().find((c) => c.method === 'sendMessage' && c.chat_id === String(chat) && c.reply_markup));
const tipId = (c) => c.reply_markup.inline_keyboard[0][0].callback_data.split(':')[1];
const reg = async (n) => (await call('/api/auth/register', { method: 'POST', body: { email: `${n}@example.com`, username: n, password: 'correct-horse-9' } })).j;

async function linked(name, chat, settings, auto = false) {
  const u = await reg(name);
  if (settings) await call('/api/settings', { method: 'PUT', token: u.token, body: settings });
  const link = await call('/api/telegram/link', { method: 'POST', token: u.token });
  assert.equal(link.s, 200);
  assert.match(link.j.url, /^https:\/\/t\.me\/BetbooksTestBot\?start=/);
  await hook(msg(chat, { text: `/start ${link.j.url.split('start=')[1]}` }));
  await waitFor(async () => true);
  const welcome = await waitFor(() => calls.find((c) => c.method === 'sendMessage' && c.chat_id === String(chat) && /Connected/.test(c.text)));
  assert.ok(welcome, 'bot confirms the link');
  assert.match(welcome.text, /screenshot of a bet slip/, 'the welcome says what the bot does');
  assert.match(welcome.text, /Undo/); assert.match(welcome.text, /\/track/); assert.match(welcome.text, /\/help/);
  assert.ok(welcome.text.length < 700, 'and stays short');
  assert.equal((await call('/api/telegram/status', { token: u.token })).j.autoAdd, true, 'adding straight away is the default');
  if (!auto) await call('/api/telegram/auto', { method: 'POST', token: u.token, body: { on: false } }); // most tests below cover the ask-first flow
  return u;
}

test('webhook rejects anyone without Telegram\'s secret, and the account links with a one-time code', async () => {
  assert.equal((await hook(msg(1, { text: 'hi' }), 'wrong')).status, 401);
  assert.ok(await waitFor(async () => (await call('/api/auth/me')).s === 401));
  const u = await reg('linker');
  const st = await waitFor(async () => { const r = await call('/api/telegram/status', { token: u.token }); return r.j.bot ? r.j : null; }) ;
  const status = (await call('/api/telegram/status', { token: u.token })).j;
  assert.equal(status.enabled, true); assert.equal(status.linked, false);
  const link = (await call('/api/telegram/link', { method: 'POST', token: u.token })).j;
  const code = link.url.split('start=')[1];
  await hook(msg(501, { text: '/start nonsense' }));
  assert.ok(await waitFor(() => calls.find((c) => c.chat_id === '501' && /expired/.test(c.text))));
  await hook(msg(501, { text: `/start ${code}` }));
  assert.ok(await waitFor(() => calls.find((c) => c.chat_id === '501' && /Connected/.test(c.text))));
  assert.equal((await call('/api/telegram/status', { token: u.token })).j.linked, true);
  await hook(msg(501, { text: `/start ${code}` })); // the code only works once
  assert.ok(await waitFor(() => calls.filter((c) => c.chat_id === '501' && /expired/.test(c.text)).length === 2));
});

test('a tip asks "Track this bet?"; Yes adds a pending bet with the default stake, No adds nothing', async () => {
  const u = await linked('yesno', 600, { defaults: { stake: 10 } });
  await hook(msg(600, { text: 'Arsenal to win at 2.1, big one' }));
  const p = await lastPrompt(600);
  assert.ok(p, 'prompt sent');
  assert.match(p.text, /Track this bet\?/); assert.match(p.text, /Arsenal to win/); assert.match(p.text, /Odds 2\.1/); assert.match(p.text, /Stake £10\.00/);
  assert.equal(p.reply_markup.inline_keyboard[0].length, 2);
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 0, 'nothing added before the answer');

  await hook(press(600, `y:${tipId(p)}`));
  const bet = await waitFor(async () => null) ?? await (async () => { for (let i = 0; i < 50; i++) { const b = (await call('/api/bets', { token: u.token })).j.bets; if (b.length) return b[0]; await new Promise((r) => setTimeout(r, 40)); } })();
  assert.equal(bet.selection, 'Arsenal to win'); assert.equal(bet.status, 'pending'); assert.equal(bet.stake, 10); assert.equal(bet.odds, 2.1);
  assert.deepEqual(bet.tags, ['telegram']);
  assert.ok(await waitFor(() => calls.find((c) => c.method === 'editMessageText' && /Tracked/.test(c.text))));
  await hook(press(600, `y:${tipId(p)}`)); // pressing again doesn't add a second one
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 1);

  const from = calls.length;
  await hook(msg(600, { text: 'Chelsea to win at 2.1' }));
  const p2 = await lastPrompt(600, from);
  await hook(press(600, `n:${tipId(p2)}`));
  assert.ok(await waitFor(() => calls.find((c) => c.method === 'editMessageText' && /Not tracked/.test(c.text) && !/no answer/.test(c.text))));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 1, 'No adds nothing');
  assert.equal((await call('/api/telegram/missed', { token: u.token })).j.missed.length, 0, 'a No is not a missed tip');
});

test('unanswered tips are logged as not placed, shown to the user, and cannot be answered late', async () => {
  const u = await linked('misser', 610, { defaults: { stake: 5 } });
  const from = calls.length;
  await hook(msg(610, { text: 'Arsenal to win at 2.1' }));
  const p = await lastPrompt(610, from);
  const missed = await waitFor(async () => { const r = (await call('/api/telegram/missed', { token: u.token })).j.missed; return r.length ? r : null; }, 6000)
    ?? await (async () => { for (let i = 0; i < 100; i++) { const r = (await call('/api/telegram/missed', { token: u.token })).j.missed; if (r.length) return r; await new Promise((r2) => setTimeout(r2, 80)); } return []; })();
  assert.equal(missed.length, 1);
  assert.equal(missed[0].selection, 'Arsenal to win'); assert.equal(missed[0].odds, 2.1);
  assert.equal((await call('/api/telegram/status', { token: u.token })).j.missed, 1);
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 0, 'not placed means not tracked');
  assert.ok(await waitFor(() => calls.find((c) => c.method === 'editMessageText' && /no answer in time/.test(c.text))));
  assert.ok(await waitFor(() => calls.find((c) => c.chat_id === '610' && /went unanswered/.test(c.text || ''))), 'the chat is told');

  await hook(press(610, `y:${tipId(p)}`)); // too late
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 0);
  assert.ok(calls.find((c) => c.method === 'answerCallbackQuery' && /Too late/.test(c.text || '')));

  await hook(msg(610, { text: '/missed' }));
  assert.ok(await waitFor(() => calls.find((c) => c.chat_id === '610' && /Arsenal to win @ 2\.1/.test(c.text || ''))));
  const id = missed[0].id;
  await call(`/api/telegram/missed/${id}`, { method: 'DELETE', token: u.token });
  assert.equal((await call('/api/telegram/missed', { token: u.token })).j.missed.length, 0);
});

test('a tip with no odds is still tracked (odds can be added in the app); a missing stake is asked for', async () => {
  const u = await linked('asker', 620); // no default stake
  const from = calls.length;
  await hook(msg(620, { text: 'noodds Arsenal to win' }));
  const p = await lastPrompt(620, from);
  assert.match(p.text, /Odds: not given/); assert.match(p.text, /Stake: not set/);
  await hook(press(620, `y:${tipId(p)}`));
  const q = await waitFor(() => calls.slice(from).find((c) => c.chat_id === '620' && /What stake/.test(c.text || '')));
  assert.ok(q, 'asks for the stake');
  assert.equal(calls.slice(from).some((c) => /What odds/.test(c.text || '')), false, 'never asks for odds');
  await hook(msg(620, { text: '£25' }));
  let bet;
  for (let i = 0; i < 60 && !bet; i++) { bet = (await call('/api/bets', { token: u.token })).j.bets[0]; await new Promise((r) => setTimeout(r, 40)); }
  assert.ok(bet, 'tracked once the stake was given');
  assert.equal(bet.stake, 25); assert.equal(bet.odds, 0);
  assert.ok(await waitFor(() => calls.find((c) => c.method === 'editMessageText' && /Add the odds in Betbooks/.test(c.text))));
});

test('with a default stake, a tip with no odds is added straight away on Yes', async () => {
  const u = await linked('noodds', 625, { defaults: { stake: 10 } });
  const from = calls.length;
  await hook(msg(625, { text: 'noodds Arsenal to win' }));
  const p = await lastPrompt(625, from);
  await hook(press(625, `y:${tipId(p)}`));
  let bet;
  for (let i = 0; i < 60 && !bet; i++) { bet = (await call('/api/bets', { token: u.token })).j.bets[0]; await new Promise((r) => setTimeout(r, 40)); }
  assert.equal(bet.stake, 10); assert.equal(bet.odds, 0); assert.equal(bet.status, 'pending');
  assert.equal(calls.slice(from).some((c) => c.chat_id === '625' && /What (odds|stake)/.test(c.text || '')), false, 'no questions at all');
});

test('screenshots are read, non-tips are declined politely, strangers are told to connect, and other chats cannot press the buttons', async () => {
  const u = await linked('photog', 630, { defaults: { stake: 10 } });
  const before = aiSeen.length;
  await hook(msg(630, { photo: [{ file_id: 'small' }, { file_id: 'big' }], caption: '' }));
  assert.ok(await lastPrompt(630));
  assert.ok(calls.find((c) => c.method === 'getFile' && c.file_id === 'big'), 'the largest size is used');
  assert.equal(aiSeen[before].images, 1);

  const from = calls.length;
  await hook(msg(630, { text: 'no bet here, just chatting' }));
  assert.ok(await waitFor(() => calls.slice(from).find((c) => c.chat_id === '630' && /couldn’t find a bet/.test(c.text || ''))));

  await hook(msg(999, { text: 'Arsenal to win' }));
  assert.ok(await waitFor(() => calls.find((c) => c.chat_id === '999' && /connect/i.test(c.text || ''))));

  const p = await lastPrompt(630);
  await hook(press(777, `y:${tipId(p)}`)); // someone else's chat
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(calls.find((c) => c.method === 'answerCallbackQuery' && /no longer available/.test(c.text || '')));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 0);

  await hook(msg(630, { text: '/stop' }));
  assert.ok(await waitFor(() => calls.find((c) => c.chat_id === '630' && /Disconnected/.test(c.text || ''))));
  assert.equal((await call('/api/telegram/status', { token: u.token })).j.linked, false);
});

const group = (from, extra, chat = -1001, type = 'supergroup') => ({ message: { chat: { id: chat, type }, from: { id: from, first_name: 'Sam' }, message_id: ++msgId, ...extra } });

test('/track as a reply in a group sends the question privately and only reacts in the group', async () => {
  const u = await linked('grouper', 640, { defaults: { stake: 10 } });
  const from = calls.length;
  await hook(group(640, { text: '/track@BetbooksTestBot', reply_to_message: { message_id: 7, text: 'Arsenal to win at 2.1 (tip of the day)' } }));
  const p = await lastPrompt(640, from);
  assert.ok(p, 'the Track this bet? question arrives in the private chat');
  assert.match(p.text, /Arsenal to win/);
  assert.ok(await waitFor(() => calls.slice(from).find((c) => c.method === 'setMessageReaction' && c.chat_id === -1001)), 'a reaction on the group message');
  assert.equal(calls.slice(from).filter((c) => c.method === 'sendMessage' && c.chat_id === -1001).length, 0, 'nothing is said in the group');
  assert.equal(aiSeen.at(-1).text.includes('tip of the day'), true, 'the replied-to message is what was read');

  await hook(press(640, `y:${tipId(p)}`));
  let bet; for (let i = 0; i < 60 && !bet; i++) { bet = (await call('/api/bets', { token: u.token })).j.bets[0]; await new Promise((r) => setTimeout(r, 40)); }
  assert.equal(bet.selection, 'Arsenal to win');

  // The same group message can't be tracked twice
  const f2 = calls.length;
  await hook(group(640, { text: '/track', reply_to_message: { message_id: 7, text: 'Arsenal to win at 2.1 (tip of the day)' } }));
  assert.ok(await waitFor(() => calls.slice(f2).find((c) => c.chat_id === '640' && /already sent/.test(c.text || ''))));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 1);
});

test('/track in a group handles photos, missing replies, strangers, other bots and ordinary chatter', async () => {
  const u = await linked('grouper2', 650, { defaults: { stake: 10 } });
  let from = calls.length;
  await hook(group(650, { text: '/track', reply_to_message: { message_id: 9, photo: [{ file_id: 'p1' }, { file_id: 'p2' }], caption: 'slip' } }, -1002));
  assert.ok(await lastPrompt(650, from));
  assert.ok(calls.find((c) => c.method === 'getFile' && c.file_id === 'p2'), 'the screenshot in the replied-to message is read');

  from = calls.length;
  await hook(group(650, { text: '/track' }, -1002)); // no reply
  assert.ok(await waitFor(() => calls.slice(from).find((c) => c.chat_id === -1002 && /Reply to the tip/.test(c.text || ''))));

  from = calls.length;
  await hook(group(888, { text: '/track', reply_to_message: { message_id: 3, text: 'Arsenal' } }, -1002)); // not connected
  assert.ok(await waitFor(() => calls.slice(from).find((c) => c.chat_id === -1002 && /connect first/.test(c.text || ''))));

  from = calls.length;
  await hook(group(650, { text: '/track@SomeOtherBot', reply_to_message: { message_id: 4, text: 'Arsenal to win at 2.1' } }, -1002));
  await hook(group(650, { text: 'Arsenal to win at 2.1, who is on this?' }, -1002)); // chatter
  await hook(group(650, { text: '/help' }, -1002));
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(calls.slice(from).filter((c) => c.method === 'sendMessage').length, 0, 'ignored: other bot, chatter, other commands');

  from = calls.length;
  await hook(msg(650, { text: '/track' })); // in the private chat
  assert.ok(await waitFor(() => calls.slice(from).find((c) => c.chat_id === '650' && /Use \/track in a group/.test(c.text || ''))));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 0);
});

test('a post with several separate bets (a unit size each) becomes several bets, sized in the tipster\'s units', async () => {
  const u = await linked('multi', 660);
  const from = calls.length;
  const aiBefore = aiSeen.length;
  await hook(msg(660, { photo: [{ file_id: 'a' }, { file_id: 'b' }], caption: 'multi\n1.5u\n0.25u\n0.1u' }));
  assert.ok(await waitFor(() => calls.slice(from).find((c) => c.chat_id === '660' && /found 3 separate bets/.test(c.text || ''))));
  const prompts = await waitFor(() => { const p = calls.slice(from).filter((c) => c.chat_id === '660' && c.reply_markup && /Track this bet/.test(c.text || '')); return p.length === 3 ? p : null; });
  assert.ok(prompts, 'three separate questions');
  assert.equal(aiSeen.length - aiBefore, 1, 'read once');
  assert.match(prompts[0].text, /\(1 of 3\)/); assert.match(prompts[0].text, /To Score in 90mins/); assert.match(prompts[0].text, /Stake 1\.5u \(£15\.00\)/);
  assert.match(prompts[1].text, /Stake 0\.25u \(£2\.50\)/); assert.match(prompts[2].text, /Stake 0\.1u \(£1\.00\)/);
  assert.equal(aiSeen.at(-1).text.includes('1.5u'), true, 'the caption was read with the image');

  for (const p of prompts) await hook(press(660, p.reply_markup.inline_keyboard[0][0].callback_data));
  let bets;
  for (let i = 0; i < 100; i++) { bets = (await call('/api/bets', { token: u.token })).j.bets; if (bets.length === 3) break; await new Promise((r) => setTimeout(r, 50)); }
  assert.equal(bets.length, 3, 'all three added, no odds questions');
  assert.equal(calls.slice(from).some((c) => /What odds/.test(c.text || '')), false);
  const by = Object.fromEntries(bets.map((b) => [b.selection, b]));
  assert.deepEqual([by['Haaland To Score in 90mins'].stake, by['Haaland To Score in 90mins'].odds], [15, 0]);
  assert.deepEqual([by['Haaland To Score a Brace'].stake, by['Haaland To Score a Brace'].odds], [2.5, 0]);
  assert.deepEqual([by['Haaland Hat Trick'].stake, by['Haaland Hat Trick'].odds], [1, 0]);
  assert.ok(bets.every((b) => b.event === 'Barcelona v Man City' && b.status === 'pending'));
});

test('answers to stake questions go to the right bet: a reply to its own question, else the one asked first', async () => {
  const u = await linked('replyer', 670); // no default stake
  const from = calls.length;
  await hook(msg(670, { text: 'Arsenal to win at 2.1 (first)' }));
  const p1 = await lastPrompt(670, from);
  await hook(msg(670, { text: 'Chelsea to win at 2.1 (second)' }));
  const p2 = await waitFor(() => [...calls].reverse().find((c) => c.chat_id === '670' && c.reply_markup && c.id !== p1.id && /Track this bet/.test(c.text)));
  await hook(press(670, p1.reply_markup.inline_keyboard[0][0].callback_data));
  await hook(press(670, p2.reply_markup.inline_keyboard[0][0].callback_data));
  const qs = await waitFor(() => { const q = calls.slice(from).filter((c) => c.chat_id === '670' && /What stake/.test(c.text || '')); return q.length === 2 ? q : null; });
  assert.ok(qs);
  await hook(msg(670, { text: '20', reply_to_message: { message_id: qs[1].id } })); // reply to the second question
  await hook(msg(670, { text: '5' }));                                              // plain: the first one asked
  let bets;
  for (let i = 0; i < 100; i++) { bets = (await call('/api/bets', { token: u.token })).j.bets; if (bets.length === 2) break; await new Promise((r) => setTimeout(r, 50)); }
  assert.equal(bets.length, 2);
  assert.deepEqual(bets.map((b) => b.stake).sort((a, b) => a - b), [5, 20]);
  const edit = (id) => calls.find((c) => c.method === 'editMessageText' && c.message_id === id && /Tracked/.test(c.text));
  assert.match((await waitFor(() => edit(p1.id))).text, /Stake £5\.00/, 'the first tip got the plain number');
  assert.match((await waitFor(() => edit(p2.id))).text, /Stake £20\.00/, 'the second tip got the reply');
});

test('by default a tip is added straight away with an Undo button, and Undo removes it', async () => {
  const u = await linked('autoadd', 680, { defaults: { stake: 10 } }, true);
  const from = calls.length;
  await hook(msg(680, { text: 'Arsenal to win at 2.1' }));
  const added = await waitFor(() => calls.slice(from).find((c) => c.method === 'sendMessage' && c.chat_id === '680' && /Added to Betbooks/.test(c.text || '')));
  assert.ok(added, 'told it was added');
  assert.equal(calls.slice(from).some((c) => /Track this bet\?/.test(c.text || '')), false, 'no question');
  assert.match(added.text, /Arsenal to win/); assert.match(added.text, /Stake £10\.00/);
  const undo = added.reply_markup.inline_keyboard[0][0];
  assert.equal(undo.text, '↩️ Undo');
  let bets;
  for (let i = 0; i < 50 && !bets?.length; i++) { bets = (await call('/api/bets', { token: u.token })).j.bets; await new Promise((r) => setTimeout(r, 40)); }
  assert.equal(bets.length, 1); assert.equal(bets[0].status, 'pending'); assert.deepEqual(bets[0].tags, ['telegram']);

  await hook(press(680, undo.callback_data));
  assert.ok(await waitFor(() => calls.find((c) => c.method === 'editMessageText' && /Removed/.test(c.text))));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 0);
  await hook(press(680, undo.callback_data)); // pressing again is harmless
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(calls.find((c) => c.method === 'answerCallbackQuery' && /Already removed/.test(c.text || '')));
  assert.equal((await call('/api/telegram/missed', { token: u.token })).j.missed.length, 0);
});

test('automatic adding: several bets are all added, a missing stake is asked once, settled bets cannot be undone, /auto flips the mode', async () => {
  const u = await linked('autoadd2', 690, { defaults: { stake: 10 } }, true);
  let from = calls.length;
  await hook(msg(690, { photo: [{ file_id: 'a' }], caption: 'multi 1.5u 0.25u 0.1u' }));
  assert.ok(await waitFor(() => calls.slice(from).find((c) => /found 3 separate bets/.test(c.text || '') && !/ask/.test(c.text))));
  let bets;
  for (let i = 0; i < 100; i++) { bets = (await call('/api/bets', { token: u.token })).j.bets; if (bets.length === 3) break; await new Promise((r) => setTimeout(r, 50)); }
  assert.deepEqual(bets.map((b) => b.stake).sort((a, b) => a - b), [1, 2.5, 15]);

  // Settled in the app: Undo must not delete it
  const added = calls.slice(from).filter((c) => /Added to Betbooks/.test(c.text || ''));
  assert.equal(added.length, 3);
  const firstUndo = added[0].reply_markup.inline_keyboard[0][0].callback_data;
  const target = bets.find((b) => added[0].text.includes(b.selection));
  await call(`/api/bets/${target.id}`, { method: 'PUT', token: u.token, body: { status: 'lost', payout: 0 } });
  await hook(press(690, firstUndo));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 3);
  assert.ok(calls.find((c) => c.method === 'answerCallbackQuery' && /already settled/.test(c.text || '')));

  // /auto off -> asks first; /auto on -> straight in
  await hook(msg(690, { text: '/auto off' }));
  assert.ok(await waitFor(() => calls.find((c) => c.chat_id === '690' && /ask “Track this bet/.test(c.text || ''))));
  assert.equal((await call('/api/telegram/status', { token: u.token })).j.autoAdd, false);
  from = calls.length;
  await hook(msg(690, { text: 'Arsenal to win at 2.1' }));
  assert.ok(await lastPrompt(690, from), 'asks again when switched off');
  await hook(msg(690, { text: '/auto on' }));
  assert.equal((await call('/api/telegram/auto', { method: 'POST', token: u.token, body: { on: true } })).j.autoAdd, true);
});

test('automatic adding with nothing to size the stake by asks for it, then adds with an Undo', async () => {
  const u = await linked('autostake', 695, null, true); // no default stake
  const from = calls.length;
  await hook(msg(695, { text: 'Arsenal to win at 2.1' }));
  assert.ok(await waitFor(() => calls.slice(from).find((c) => c.chat_id === '695' && /What stake/.test(c.text || ''))));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 0, 'not added until it has a stake');
  await hook(msg(695, { text: '12' }));
  const added = await waitFor(() => calls.slice(from).find((c) => c.chat_id === '695' && /Added to Betbooks/.test(c.text || '') && /£12\.00/.test(c.text)));
  assert.ok(added); assert.ok(added.reply_markup.inline_keyboard[0][0].callback_data.startsWith('u:'));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets[0].stake, 12);
});

test('an album of three slips is three bets, one per picture, with the caption units in the order sent', async () => {
  const u = await linked('albumist', 780, { defaults: { stake: 10 } }, true);
  const from = calls.length;
  // Telegram sends one message per picture; the caption rides on one of them. Order sent: big, small left, small right.
  const photo = (id, mid, extra = {}) => msg(780, { message_id: mid, media_group_id: 'grp1', photo: [{ file_id: id }], ...extra });
  await hook(photo('alb1', 41));
  await hook(photo('alb3', 43, { caption: '1u\n0.25u\n0.1u' }));
  await hook(photo('alb2', 42)); // arrives out of order: message ids put it back
  const added = await waitFor(async () => { const b = (await call('/api/bets', { token: u.token })).j.bets; return b.length >= 3 ? b : null; }, 6000)
    ?? await (async () => { for (let i = 0; i < 80; i++) { const b = (await call('/api/bets', { token: u.token })).j.bets; if (b.length >= 3) return b; await new Promise((r) => setTimeout(r, 60)); } return (await call('/api/bets', { token: u.token })).j.bets; })();
  assert.equal(added.length, 3, 'three pictures, three bets, not four');
  const by = (re) => added.find((b) => re.test(b.selection));
  const double = by(/Luca Williams-Barnett Player 2\+/), b2 = by(/3\+ Fouls/), b3 = by(/4\+ Fouls/);
  assert.ok(double && b2 && b3, 'each picture became one bet, none split into its legs');
  assert.equal(double.odds, 2.59);
  assert.equal(b2.odds, 10.25);
  // 1u, 0.25u, 0.1u go to the first, second and third picture. (Unit size is £10 here.)
  assert.equal(double.stake, 10);
  assert.equal(b2.stake, 2.5);
  assert.equal(b3.stake, 1);
  // The AI was asked about each picture on its own, not told they were one slip.
  const asked = aiSeen.slice(-3);
  assert.ok(asked.every((x) => x.images === 1), 'one picture per read');
  void from;
});

test('a screenshot of an X post: the tip, its unit size and its winnings boost come from the post text inside the picture', async () => {
  const u = await linked('xposter', 790, { defaults: { stake: 10 } }, true);
  await hook(msg(790, { photo: [{ file_id: 'xpost1' }] })); // no caption: everything is in the picture
  const bet = await (async () => { for (let i = 0; i < 80; i++) { const b = (await call('/api/bets', { token: u.token })).j.bets; if (b.length) return b[0]; await new Promise((r) => setTimeout(r, 60)); } return null; })();
  assert.ok(bet, 'added');
  assert.equal(bet.selection, 'Haaland anytime goalscorer');
  assert.equal(bet.boost, 0.25, 'the +25% winnings boost in the post is applied');
  assert.equal(bet.stake, 10, '1u from the post text, on a £10 unit');
  const added = calls.find((c) => c.method === 'sendMessage' && c.chat_id === '790' && /Added to Betbooks/.test(c.text || ''));
  assert.match(added.text, /\+25% boost/, 'and the bot says so');
});
