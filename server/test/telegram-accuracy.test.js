// Reading tips accurately: unit sizes matched to the user's own unit size, each-way, accumulators and
// bet builders, and what the bot does with results, system bets, lay bets and posts it isn't sure about.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 7500 + Math.floor(Math.random() * 200);
const FAKE = PORT + 300;
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'betbooks-tga-'));
const SECRET = 'acc-secret';
const calls = [];
let msgId = 900; let fake, server;

const single = (o = {}) => ({
  selection: 'Arsenal to win', event: 'Arsenal v Chelsea', sport: 'Football', bet_type: 'Single',
  parts: [{ type: 'single', odds: o.odds ?? 2.1, event: 'Arsenal v Chelsea', sport: 'Football', selections: [o.selection || 'Arsenal to win'] }],
  odds: 2.1, stake: 0, stake_units: 0, status: 'pending', ...o,
});
// What the fake AI answers, chosen by a keyword in the post.
function answer(text) {
  const wrap = (bets, confidence = 0.9) => JSON.stringify({ bets, confidence });
  if (/\bEWCASE\b/.test(text)) return wrap([single({ selection: 'Hyde Park Corner', event: 'Ascot 15:30', sport: 'Horse Racing', odds: 9, each_way: true, ew_fraction: '1/4', ew_places: 3, stake_units: 1 })]);
  if (/\bEWMISSED\b/.test(text)) return wrap([single({ selection: 'Hyde Park Corner', event: 'Ascot 15:30', sport: 'Horse Racing', odds: 9, stake_units: 1 })]); // the AI missed the EW
  // The AI getting a racing list wrong the way it did in the owner's check: fractions without the +1, EW on every runner
  if (/\bBOOSTED\b/.test(text)) return wrap([single({ selection: 'Haaland anytime goalscorer', odds: 3, stake_units: 1 })]);
  if (/\bWRONGCARD\b/.test(text)) return wrap([
    single({ selection: 'Copper Beech', event: 'Cheltenham 12:45', sport: 'Horse Racing', odds: 2.25 }), single({ selection: 'Kandy Park', event: 'Cheltenham 13:10', sport: 'Horse Racing', odds: 1.5, each_way: true, ew_fraction: '1/5', ew_places: 3 }),
    single({ selection: 'Thunder Road', event: 'Moulins 14:45', sport: 'Horse Racing', odds: 6.5, each_way: true, ew_fraction: '1/5', ew_places: 3 })]);
  if (/\bPAUCARD\b/.test(text)) return wrap([ // the AI merged the "&" line into one bet: four bets, not five
    single({ selection: 'Ninja D’Aubrelle', event: 'Pau 10:45', sport: 'Horse Racing', odds: 5 }), single({ selection: 'Alhena', event: 'Pau 12:27', sport: 'Horse Racing', odds: 6 }),
    single({ selection: 'Kandy Park', event: 'Pau 13:12', sport: 'Horse Racing', odds: 3.75 }), single({ selection: 'Mogambo', event: 'Pau 13:47', sport: 'Horse Racing', odds: 4.5 })]);
  if (/\bRACECARD\b/.test(text)) return wrap([]); // the AI calling a racing list "no bet"
  if (/\bRESULTCASE\b/.test(text)) return wrap([single({ status: 'won' })]);
  if (/\bRESULTEMPTY\b/.test(text)) return wrap([]);
  if (/\bSYSTEMCASE\b/.test(text)) return wrap([single({ selection: 'Lucky 15: A, B, C, D', unsupported: 'system' })]);
  if (/\bLAYCASE\b/.test(text)) return wrap([single({ selection: 'Man Utd to lose', unsupported: 'lay' })]);
  if (/\bLOWCONF\b/.test(text)) return wrap([single({ stake_units: 1 })], 0.3);
  if (/\bMISSED\b/.test(text)) return wrap([single({ odds: 0, stake_units: 0 })]);
  if (/\bWRONGUNITS\b/.test(text)) return wrap([single({ stake_units: 5 })]);
  // One slip holding two priced selections that the AI bundled into a single bet
  if (/\bBUNDLED\b/.test(text)) return wrap([{ selection: 'Stepanov 2+ goals / Stepanov 3+ goals', event: '', sport: 'Football', bet_type: 'Accumulator', parts: [
    { type: 'single', odds: 21, event: 'Ajax v FC Utrecht', sport: 'Football', selections: ['Artem Stepanov To Score Two or More Goals'] },
    { type: 'single', odds: 126, event: 'Ajax v FC Utrecht', sport: 'Football', selections: ['Artem Stepanov To Score Three or More Goals'] }], odds: 2646, stake_units: 0, status: 'pending' }]);
  if (/\bAMBIG\b/.test(text)) return wrap([single({ selection: 'Arsenal' }), single({ selection: 'Chelsea' })]);
  if (/\bACCACASE\b/.test(text)) return wrap([{ selection: 'Arsenal to win / Chelsea to win', event: '', sport: 'Football', bet_type: 'Accumulator', parts: [
    { type: 'single', odds: 1.8, event: 'A v B', sport: 'Football', selections: ['Arsenal to win'] }, { type: 'single', odds: 2, event: 'C v D', sport: 'Football', selections: ['Chelsea to win'] }], odds: 3.6, stake_units: 2, status: 'pending' }]);
  if (/\bBUILDERCASE\b/.test(text)) return wrap([{ selection: 'Saka to score / Over 2.5 goals', event: 'Arsenal v Chelsea', sport: 'Football', bet_type: 'Bet builder', parts: [
    { type: 'builder', odds: 6.5, event: 'Arsenal v Chelsea', sport: 'Football', selections: ['Saka to score', 'Over 2.5 goals'] }], odds: 6.5, stake_units: 1, status: 'pending' }]);
  if (/\bBUILDERCASE\b/.test(text)) return '';
  return wrap([single({ stake_units: /0\.5u/.test(text) ? 0.5 : 2 })]);
}

before(async () => {
  fake = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      const send = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
      if (req.url.startsWith('/v1/messages')) {
        const j = JSON.parse(body || '{}');
        const text = (j.messages?.[0]?.content || []).filter((p) => p.type === 'text').map((p) => p.text).join(' ');
        return send({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: answer(text) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
      }
      const method = req.url.match(/^\/bottok\/(\w+)/)?.[1];
      calls.push({ method, ...(body ? JSON.parse(body) : {}) });
      if (method === 'getMe') return send({ ok: true, result: { username: 'BetbooksTestBot' } });
      if (method === 'sendMessage') { const id = ++msgId; calls[calls.length - 1].id = id; return send({ ok: true, result: { message_id: id } }); }
      send({ ok: true, result: true });
    });
  });
  await new Promise((r) => fake.listen(FAKE, '127.0.0.1', r));
  server = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 'a.db'), JWT_SECRET: 'test-secret-not-real-0123456789', NODE_ENV: 'development',
      TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_API_BASE: `http://127.0.0.1:${FAKE}`, TELEGRAM_WEBHOOK_SECRET: SECRET, TELEGRAM_TIP_TTL_HOURS: '5', TELEGRAM_SWEEP_MS: '60000',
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
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 40)); } return null; };
const sent = (chat, re, from = 0) => calls.slice(from).find((c) => c.method === 'sendMessage' && c.chat_id === String(chat) && re.test(c.text || ''));
const reg = async (n) => (await call('/api/auth/register', { method: 'POST', body: { email: `${n}@example.com`, username: n, password: 'correct-horse-9' } })).j;
async function linked(name, chat, settings, auto = true) {
  const u = await reg(name);
  if (settings) await call('/api/settings', { method: 'PUT', token: u.token, body: settings });
  const link = (await call('/api/telegram/link', { method: 'POST', token: u.token })).j;
  await hook(msg(chat, { text: `/start ${link.url.split('start=')[1]}` }));
  assert.ok(await waitFor(() => sent(chat, /Connected/)));
  if (!auto) await call('/api/telegram/auto', { method: 'POST', token: u.token, body: { on: false } });
  return u;
}
const firstBet = async (u) => { for (let i = 0; i < 60; i++) { const b = (await call('/api/bets', { token: u.token })).j.bets; if (b.length) return b[0]; await new Promise((r) => setTimeout(r, 40)); } return null; };

test('a tip in units is sized in the USER\'s unit (their unit size, not the tipster\'s): 2u = £50 on a £25 unit, 0.5u = £12.50', async () => {
  const u = await linked('unit25', 801, { staking: { mode: 'both', unitSize: 25 } });
  await hook(msg(801, { text: 'Arsenal to win @ 2.1 2u' }));
  const b = await firstBet(u);
  assert.equal(b.stake, 50); assert.equal(b.odds, 2.1);
  const added = await waitFor(() => sent(801, /Added to Betbooks/));
  assert.match(added.text, /Stake 2u \(£50\.00\)/);
  await hook(msg(801, { text: 'Arsenal to win @ 2.1 0.5u' }));
  const all = await waitFor(async () => { const l = (await call('/api/bets', { token: u.token })).j.bets; return l.length === 2 ? l : null; });
  assert.deepEqual(all.map((x) => x.stake).sort((x, y) => x - y), [12.5, 50]);
});

test('each-way: "1pt e/w" puts 2 units on in total, and the each-way terms are kept', async () => {
  const u = await linked('ewunits', 802, { staking: { mode: 'units', unitSize: 10 } });
  await hook(msg(802, { text: 'EWCASE Hyde Park Corner 3:30 Ascot 1pt e/w @ 8/1 1/4 odds 3 places' }));
  const b = await firstBet(u);
  assert.equal(b.stake, 20, '1 unit on the win + 1 unit on the place');
  assert.equal(b.each_way, true); assert.equal(b.ew_fraction, '1/4'); assert.equal(b.odds, 9);
  assert.match((await waitFor(() => sent(802, /Added to Betbooks/))).text, /Stake 1u e\/w \(£20\.00 in total\)/);
});

test('accumulators and bet builders keep their type, legs and combined price', async () => {
  const u = await linked('types', 803, { defaults: { stake: 10 } });
  await hook(msg(803, { text: 'ACCACASE double Arsenal + Chelsea @ 3.6 2u' }));
  let b = await firstBet(u);
  assert.equal(b.bet_type, 'Double'); assert.equal(b.odds, 3.6); assert.equal(b.legs.length, 2); assert.equal(b.stake, 20);
  await hook(msg(803, { text: 'BUILDERCASE Saka to score + over 2.5 goals BB @ 6.5 1u' }));
  const all = await waitFor(async () => { const l = (await call('/api/bets', { token: u.token })).j.bets; return l.length === 2 ? l : null; });
  b = all.find((x) => x.bet_type === 'Bet builder');
  assert.ok(b); assert.equal(b.odds, 6.5); assert.equal(b.stake, 10);
});

test('the text is used to fix what the reader got wrong or missed: a missed unit size and price, a wrong unit size', async () => {
  const u = await linked('fixes', 804, { staking: { mode: 'units', unitSize: 10 } });
  await hook(msg(804, { text: 'MISSED Arsenal to win @ 2.1 1.5u' }));
  const b = await firstBet(u);
  assert.equal(b.stake, 15, 'the reader missed the 1.5u, the post says it');
  assert.equal(b.odds, 2.1, 'and the marked price');
  await hook(msg(804, { text: 'WRONGUNITS Arsenal to win 2pts' }));
  const all = await waitFor(async () => { const l = (await call('/api/bets', { token: u.token })).j.bets; return l.length === 2 ? l : null; });
  assert.ok(all.some((x) => x.stake === 20), 'the reader said 5, the post says 2pts');
});

test('results, system bets and lay bets are not added, and the bot says why', async () => {
  const u = await linked('skips', 805, { defaults: { stake: 10 } });
  let from = calls.length;
  await hook(msg(805, { text: 'RESULTCASE WINNER Arsenal won @ 2.1 +1.1u' }));
  assert.ok(await waitFor(() => sent(805, /looks like a result/, from)));
  from = calls.length;
  await hook(msg(805, { text: 'RESULTEMPTY WINNER ✅ Arsenal won @ 2.1, +1.1u 🔥 another one in the bag' })); // the reader found no bet at all
  assert.ok(await waitFor(() => sent(805, /looks like a result/, from)), 'still says it is a result');
  from = calls.length;
  await hook(msg(805, { text: 'SYSTEMCASE Lucky 15 A B C D £1 per bet' }));
  assert.ok(await waitFor(() => sent(805, /system bet/, from)));
  from = calls.length;
  await hook(msg(805, { text: 'LAYCASE Lay Man Utd at 3.4 for 1u' }));
  assert.ok(await waitFor(() => sent(805, /lay bet/, from)));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await call('/api/bets', { token: u.token })).j.bets.length, 0);
});

test('automatic means automatic: when the reader is unsure the bet still goes straight in, with a note to check it', async () => {
  const u = await linked('unsure', 806, { defaults: { stake: 10 } });
  let from = calls.length;
  await hook(msg(806, { text: 'LOWCONF Arsenal maybe 1u' }));
  assert.ok(await waitFor(() => sent(806, /not completely sure/, from)), 'a note to check it');
  assert.ok(await firstBet(u), 'but it was added, not asked about');
  assert.equal(calls.slice(from).filter((c) => /Track this bet\?/.test(c.text || '')).length, 0, 'no "Track this bet?" question');
  assert.ok(sent(806, /Added to Betbooks/, from).reply_markup, 'with an Undo button');

  from = calls.length;
  await hook(msg(806, { text: 'AMBIG Arsenal 1u, Chelsea 2u, Spurs 3u' }));
  assert.ok(await waitFor(() => sent(806, /not completely sure/, from)));
  assert.ok(await waitFor(async () => (await call('/api/bets', { token: u.token })).j.bets.length >= 3), 'both of these were added too');
  assert.equal(calls.slice(from).filter((c) => /Track this bet\?/.test(c.text || '')).length, 0);
});

test('one slip with two priced selections and two unit sizes in the caption is two bets, one per selection', async () => {
  const u = await linked('splitter', 807, { defaults: { stake: 10 } });
  const from = calls.length;
  await hook(msg(807, { text: 'BUNDLED Stepanov 2+ goals 1.5u / Stepanov 3+ goals 0.25u' }));
  assert.ok(await waitFor(async () => (await call('/api/bets', { token: u.token })).j.bets.length >= 2), 'two bets');
  const bets = (await call('/api/bets', { token: u.token })).j.bets;
  assert.equal(bets.length, 2);
  const two = bets.find((b) => /Two or More Goals/.test(b.selection)), three = bets.find((b) => /Three or More Goals/.test(b.selection));
  assert.ok(two && three);
  assert.equal(two.odds, 21); assert.equal(three.odds, 126);
  assert.equal(two.stake, 15); assert.equal(three.stake, 2.5, 'each gets its own unit size');
  assert.equal(calls.slice(from).filter((c) => /Track this bet\?/.test(c.text || '')).length, 0);
});

test('a racing card with no stakes is five bets, read from the text even when the AI finds none', async () => {
  const u = await linked('racer', 808, { defaults: { stake: 10 } });
  const card = 'RACECARD\nChantilly\n10:42 - Reach The Sky 6/5\n11:17 - Namaari 9/4\n11:52 - Fashion City 3/1\n\nMoulins\n12:44 - Mieux Qu’Avant 5/1 EW\n13:19 - Etonnant 4/1';
  await hook(msg(808, { text: card }));
  assert.ok(await waitFor(async () => (await call('/api/bets', { token: u.token })).j.bets.length >= 5, 6000), 'all five added');
  const bets = (await call('/api/bets', { token: u.token })).j.bets;
  assert.equal(bets.length, 5);
  const by = (n) => bets.find((b) => b.selection === n);
  assert.equal(by('Reach The Sky').odds, 2.2); assert.equal(by('Reach The Sky').event, 'Chantilly 10:42');
  assert.equal(by('Namaari').odds, 3.25);
  assert.equal(by('Fashion City').odds, 4);
  assert.equal(by('Etonnant').event, 'Moulins 13:19');
  const ew = by('Mieux Qu’Avant');
  assert.equal(ew.odds, 6); assert.equal(ew.each_way, true);
  assert.equal(by('Namaari').sport, 'Horse Racing');
  assert.equal(by('Namaari').stake, 10, 'no unit sizes given: your default stake');
  assert.equal(ew.stake, 20, 'each-way: the default stake goes on the win AND the place');
});

test('a bet marked EW in the post is each-way even if the AI missed it, with the right stake and returns', async () => {
  const u = await linked('ewfixer', 809, { defaults: { stake: 10 } });
  await hook(msg(809, { text: 'EWMISSED Hyde Park Corner 3:30 Ascot 8/1 EW (1/4 odds, 3 places) 1u' }));
  const bet = await firstBet(u);
  assert.ok(bet, 'added');
  assert.equal(bet.each_way, true, 'EW recognised');
  assert.equal(bet.ew_fraction, '1/4'); assert.equal(bet.ew_places, 3);
  assert.equal(bet.stake, 20, '1u each way = 1u on the win + 1u on the place = £20 total');
  // Marking it won in the app pays win + place: 10 at 9.0, plus 10 at (1 + 8 x 1/4) = 3.0 -> 90 + 30 = 120
  const { settlePayout } = await import('../src/lib/settle.js');
  assert.equal(settlePayout(bet, 'won'), 120);
  assert.equal(settlePayout(bet, 'placed'), 30);
  assert.equal(calls.filter((c) => /Each way/.test(c.text || '')).length > 0, true, 'the bot says it is each way');
});

test('two runners joined by "&" on one line are two bets; EW belongs to the runner whose price it follows', async () => {
  const u = await linked('pau', 810, { defaults: { stake: 10 } });
  await hook(msg(810, { text: 'PAUCARD\nPau ⛰️\n10:45 - Ninja D’Aubrelle 4/1 & Katarakt 7/1 EW\n12:27 - Alhena 5/1 EW\n13:12 - Kandy Park 11/4\n13:47 - Mogambo 7/2' }));
  assert.ok(await waitFor(async () => (await call('/api/bets', { token: u.token })).j.bets.length >= 5, 6000), 'five bets');
  const bets = (await call('/api/bets', { token: u.token })).j.bets;
  assert.equal(bets.length, 5);
  const by = (n) => bets.find((b) => b.selection === n);
  assert.equal(by('Ninja D’Aubrelle').odds, 5); assert.equal(by('Ninja D’Aubrelle').each_way, false);
  assert.equal(by('Katarakt').odds, 8); assert.equal(by('Katarakt').each_way, true);
  assert.equal(by('Katarakt').event, 'Pau 10:45'); assert.equal(by('Ninja D’Aubrelle').event, 'Pau 10:45');
  assert.equal(by('Alhena').each_way, true);
  assert.equal(by('Kandy Park').odds, 3.75); assert.equal(by('Mogambo').odds, 4.5);
  assert.equal(by('Katarakt').stake, 20); assert.equal(by('Mogambo').stake, 10);
});

test('a post that is just a racing list is read from its lines: wrong fractions and wrong EW from the AI are overruled', async () => {
  const u = await linked('cardfix', 811, { defaults: { stake: 10 } });
  await hook(msg(811, { text: 'WRONGCARD\nCheltenham 🏇\n12:45 Copper Beech 9/4\n13:10 Kandy Park 6/4\n\nMoulins\n14:45 Thunder Road 13/2' }));
  assert.ok(await waitFor(async () => (await call('/api/bets', { token: u.token })).j.bets.length >= 3, 6000));
  const bets = (await call('/api/bets', { token: u.token })).j.bets;
  const by = (n) => bets.find((b) => b.selection === n);
  assert.equal(bets.length, 3);
  assert.equal(by('Copper Beech').odds, 3.25, '9/4 is 3.25, not 2.25');
  assert.equal(by('Kandy Park').odds, 2.5, '6/4 is 2.5, not 1.5');
  assert.equal(by('Thunder Road').odds, 7.5);
  assert.deepEqual(bets.map((b) => b.each_way), [false, false, false], 'none of them said EW');
});

test('a percentage winnings boost in the post is applied to its own bet; a price boost is not', async () => {
  const u = await linked('booster', 812, { defaults: { stake: 10 } });
  await hook(msg(812, { text: 'BOOSTED Haaland anytime goalscorer 2/1 +25% winnings boost 1u' }));
  const bet = await firstBet(u);
  assert.ok(bet);
  assert.equal(bet.boost, 0.25);
  const { settlePayout } = await import('../src/lib/settle.js');
  assert.equal(settlePayout(bet, 'won'), 10 + (30 - 10) * 1.25, 'the boost lifts the profit, not the stake');

  const v = await linked('priceboost', 813, { defaults: { stake: 10 } });
  await hook(msg(813, { text: 'BOOSTED Haaland anytime goalscorer boosted to 2/1 (was 6/4) price boost 1u' }));
  const bet2 = await firstBet(v);
  assert.equal(bet2.boost, 0, 'a boosted price is already in the odds');
});
