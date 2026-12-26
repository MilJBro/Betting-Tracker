import { nanoid } from 'nanoid';
import { db } from './db.js';
import { config } from './config.js';
import { say, editText, tg, downloadFile, react, botUsername } from './telegram.js';
import { readTips } from './tipReader.js';
import { insertBet } from '../routes/bets.js';
import { canReadTip, recordTip, telegramAllowance, FREE_TELEGRAM_LIMIT, isPro } from './plan.js';
import { isAdmin } from './admin.js';
import { mergeSettings } from './defaults.js';
import { settlePayout } from './settle.js';

// ---- Free allowance: the Pro nudge --------------------------------------------------------------------
// When the free tip reads are nearly or fully used, say so, say when they come back, and offer Pro with a tappable
// button (a plain link when the site address isn't https, which Telegram won't accept for a button).
export function nextResetLabel(now = new Date()) {
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)); // matches the monthly count in plan.js
  return first.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** What to send as the allowance runs out. `kind`: 'one-left' | 'last' | 'blocked'. Returns { text, extra }. */
export function proNudge(kind, now = new Date()) {
  const url = `${config.appUrl}/pricing`;
  const button = url.startsWith('https://');
  const back = `Your free reads come back on ${nextResetLabel(now)}.`;
  const tail = button ? '' : `\n\nGo Pro for unlimited: ${url}`;
  const text = kind === 'one-left'
    ? `That’s 1 free tip read left this month. ${back}\n\nWith Pro there’s no limit, so every tip you send is tracked.${tail}`
    : kind === 'last'
      ? `That was your last free tip read this month (${FREE_TELEGRAM_LIMIT} of ${FREE_TELEGRAM_LIMIT}). ${back}\n\nWith Pro there’s no limit, so every tip you send is tracked.${tail}`
      : `You’ve used your ${FREE_TELEGRAM_LIMIT} free tip reads for this month, so I can’t add this one. ${back}\n\nWith Pro there’s no limit.${tail}`;
  return { text, extra: button ? { reply_markup: { inline_keyboard: [[{ text: 'See Pro', url }]] } } : {} };
}

// A tip arrives (text or screenshot), we ask "Track this bet?", and the answer decides:
//   Yes -> saved as a pending bet     No -> dropped     no answer in time -> "missed".
const KB = (id) => ({
  inline_keyboard: [[
    { text: '✅ Yes, track it', callback_data: `y:${id}` },
    { text: '❌ No', callback_data: `n:${id}` },
  ]],
});

const UNDO = (id) => ({ inline_keyboard: [[{ text: '↩️ Undo', callback_data: `u:${id}` }]] });

const ttlMs = () => config.telegram.tipTtlHours * 3600 * 1000;
const dayLabel = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

// ---- helpers -------------------------------------------------------------------------
function settingsOf(userId) {
  const row = db.prepare('SELECT data FROM settings WHERE user_id = ?').get(userId);
  return mergeSettings(row ? JSON.parse(row.data) : null);
}
function money(amount, currency = 'GBP') {
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(amount); }
  catch { return `${amount}`; }
}
// The stake to use for a tip: the user's default from Customise (entered in units when they
// work in units), turned into money. null when they haven't set one.
export function defaultStake(settings) {
  const v = settings.defaults?.stake;
  if (v === '' || v == null || !(Number(v) > 0)) return null;
  const inUnits = settings.staking?.mode !== 'currency';
  const size = Number(settings.staking?.unitSize) || 0;
  if (inUnits && size > 0) return Math.round(Number(v) * size * 100) / 100;
  return Number(v);
}
// The stake for a particular tip. Tipsters often size bets in units ("1.5u"); when they
// do, that many of YOUR units is used, so different sized bets keep their proportions.
// Otherwise the default stake applies. null when neither is available.
export function stakeFor(settings, bet) {
  const size = Number(settings.staking?.unitSize) || 0;
  const u = Number(bet?.stake_units) || 0;
  // Each-way: the tipster's "1pt e/w" is 1 on the win AND 1 on the place, so 2 units go on in total.
  if (u > 0 && size > 0) return Math.round(u * size * (bet?.each_way ? 2 : 1) * 100) / 100;
  // Your default stake is for one part: an each-way bet puts it on the win AND the place, so twice goes on.
  const d = defaultStake(settings);
  return d != null && bet?.each_way ? Math.round(d * 2 * 100) / 100 : d;
}

const parseStakeText = (t) => {
  const m = String(t || '').trim().replace(/^[£$€]/, '').match(/^(\d+(?:\.\d+)?)\s*(?:u|units?)?$/i);
  return m && Number(m[1]) > 0 ? { value: Number(m[1]), units: /u/i.test(String(t)) } : null;
};

function describe(bet, stakeText) {
  const lines = [bet.selection];
  const meta = [bet.sport, bet.event, bet.each_way ? 'Each way' : (bet.bet_type && bet.bet_type !== 'Single' ? bet.bet_type : '')].filter(Boolean).join(' · ');
  if (meta) lines.push(meta);
  lines.push([bet.odds > 1 ? `Odds ${bet.odds}` : 'Odds: not given (add them in the app)', Number(bet.boost) > 0 ? `+${Math.round(Number(bet.boost) * 1000) / 10}% boost` : '', stakeText].filter(Boolean).join(' · '));
  return lines.join('\n');
}
function stakeLine(userId, bet) {
  const st = settingsOf(userId);
  const s = stakeFor(st, bet);
  if (s == null) return 'Stake: not set';
  const u = Number(bet?.stake_units) || 0;
  if (u > 0) return `Stake ${u}u${bet?.each_way ? ' e/w' : ''} (${money(s, st.currency)}${bet?.each_way ? ' in total' : ''})`;
  return `Stake ${money(s, st.currency)}`;
}

const linkOf = (chatId) => db.prepare('SELECT user_id, name FROM telegram_links WHERE chat_id = ?').get(String(chatId));
const tipById = (id) => db.prepare('SELECT * FROM telegram_tips WHERE id = ?').get(id);

// ---- tracking --------------------------------------------------------------------------
// Save the tip as a bet. `missing` tells the caller what to ask for first.
function trackTip(tip, patch = {}) {
  const bet = { ...JSON.parse(tip.bet), ...patch };
  const settings = settingsOf(tip.user_id);
  if (!(Number(bet.odds) > 1)) bet.odds = 0; // no price given: track it anyway, the odds can be added in the app
  if (!(Number(bet.stake) > 0)) {
    const d = stakeFor(settings, bet);
    if (d == null) return { missing: 'stake', bet };
    bet.stake = d;
  }
  const r = insertBet(tip.user_id, {
    ...bet,
    status: 'pending',
    payout: null,
    placed_at: new Date().toISOString().slice(0, 10),
    bookmaker: bet.bookmaker || settings.defaults?.bookmaker || '',
    tags: ['telegram'],
  });
  if (r.error) return { error: r.error, bet };
  db.prepare(`UPDATE telegram_tips SET status = 'tracked', awaiting = NULL, answered_at = ?, bet_id = ?, bet = ? WHERE id = ?`)
    .run(Date.now(), r.bet.id, JSON.stringify(bet), tip.id);
  return { done: r.bet, bet, settings };
}

async function finishOrAsk(tip, patch = {}) {
  const r = trackTip(tip, patch);
  const chat = tip.chat_id;
  if (r.done) {
    const note = r.bet.odds > 1 ? '' : '\n\nAdd the odds in Betbooks when you have them, so the bet can be settled.';
    const u = Number(r.bet.stake_units) || 0;
    const body = describe(r.bet, u > 0
      ? `Stake ${u}u${r.bet.each_way ? ' e/w' : ''} (${money(r.done.stake, r.settings.currency)}${r.bet.each_way ? ' in total' : ''})`
      : `Stake ${money(r.done.stake, r.settings.currency)}`);
    if (tip.prompt_message_id) {
      // They tapped Yes on a question: close that message off.
      await editText(chat, tip.prompt_message_id, `✅ Tracked\n\n${body}${note}`);
    } else {
      // Added automatically: say so, with a way back if it was read wrongly.
      const sent = await say(chat, `✅ Added to Betbooks\n\n${body}${note}`, { reply_markup: UNDO(tip.id) });
      if (sent?.message_id) db.prepare('UPDATE telegram_tips SET prompt_message_id = ? WHERE id = ?').run(sent.message_id, tip.id);
    }
    return;
  }
  if (r.error) {
    await say(chat, `Couldn’t track that: ${r.error}`);
    return;
  }
  db.prepare('UPDATE telegram_tips SET awaiting = ?, bet = ?, asked_at = ? WHERE id = ?').run(r.missing, JSON.stringify(r.bet), Date.now(), tip.id);
  const what = r.bet.selection.length > 60 ? `${r.bet.selection.slice(0, 57)}…` : r.bet.selection;
  const asked = await say(chat,
    `What stake are you putting on ${what}? Reply with an amount, like 10. You can set a default stake in the add-a-bet form (Edit fields) so I don’t need to ask.`);
  if (asked?.message_id) db.prepare('UPDATE telegram_tips SET ask_message_id = ? WHERE id = ?').run(asked.message_id, tip.id);
}

// ---- incoming tips -----------------------------------------------------------------------
const recent = new Map(); // chat -> timestamps, to cap how fast one chat can spend AI reads
const warnedAt = new Map(); // chat -> when we last said "slow down", so it's said once, not once per message
// An hour's allowance: 20 for a free account, three times that for Pro, ten times for the owner (who tests with piles of tips).
const BASE_PER_HOUR = Number(process.env.TELEGRAM_TIPS_PER_HOUR) || 20;
const perHour = (userId) => (isAdmin(userId) ? BASE_PER_HOUR * 10 : isPro(userId) ? BASE_PER_HOUR * 3 : BASE_PER_HOUR);
function limited(chatId, userId) {
  const now = Date.now();
  const list = (recent.get(chatId) || []).filter((t) => now - t < 3600_000);
  if (list.length >= perHour(userId)) { recent.set(chatId, list); return { waitMin: Math.max(1, Math.ceil((list[0] + 3600_000 - now) / 60_000)) }; }
  list.push(now); recent.set(chatId, list);
  return null;
}

async function handleTip(link, msg, source = null) {
  const chat = String(msg.chat.id);
  if (!config.anthropic.apiKey) { await say(chat, 'Reading tips isn’t switched on yet. Sorry!'); return false; }
  const slow = limited(chat, link.user_id);
  if (slow) {
    // Say it once (not once per message) with how long to wait.
    if (Date.now() - (warnedAt.get(chat) || 0) > 10 * 60_000) {
      warnedAt.set(chat, Date.now());
      await say(chat, `That’s a lot of tips in a short time, so I’m pausing for about ${slow.waitMin} minute${slow.waitMin === 1 ? '' : 's'}. Send the rest after that.`);
    }
    return false;
  }
  if (!canReadTip(link.user_id)) {
    const n = proNudge('blocked');
    await say(chat, n.text, n.extra);
    return false;
  }
  const text = msg.text || msg.caption || '';
  const images = [];
  // One picture, or several from an album (see the album buffering below), in the order they were sent.
  const fileIds = msg._fileIds || [msg.photo?.length ? msg.photo[msg.photo.length - 1].file_id
    : /^image\/(jpeg|png|webp|gif)$/.test(msg.document?.mime_type || '') ? msg.document.file_id : null].filter(Boolean);
  let unopened = 0;
  for (const fileId of fileIds.slice(0, 6)) {
    let f = null;
    for (let attempt = 0; attempt < 2 && !f; attempt++) {
      try { f = await downloadFile(fileId); } catch { /* try once more */ }
    }
    if (f) images.push({ data: f.data, media: f.media }); else unopened++;
  }
  if (unopened) {
    if (!images.length) {
      await say(chat, 'I couldn’t open that image. Try sending it again, or paste the tip as text.');
      return false;
    }
    // Some opened, some didn't: the order no longer lines up with the caption, so say so.
    await say(chat, `I couldn’t open ${unopened === 1 ? 'one of the images' : `${unopened} of the images`}, so please check what I add.`);
  }
  if (!images.length && text.trim().length < 3) {
    await say(chat, 'Send me a tip as text, or a screenshot of the bet.');
    return false;
  }
  let out;
  try {
    out = await readTips({ images, text });
  } catch (e) {
    await say(chat, e.message || 'I couldn’t read that. Try again in a moment.');
    return false;
  }
  const { bets, skipped, unsure, oddsOrder } = out;
  // Things that aren't tips to follow are said so, not silently dropped.
  for (const sk of skipped) {
    const what = sk.selection ? `“${sk.selection.length > 60 ? `${sk.selection.slice(0, 57)}…` : sk.selection}”` : 'That';
    await say(chat, sk.reason === 'result'
      ? `${what} looks like a result, not a new tip, so I didn’t add it.`
      : sk.reason === 'lay'
        ? `${what} is a lay bet. I can’t track those yet, so add it in Betbooks if you want it.`
        : `${what} is a system bet (a Trixie, Yankee, Lucky 15 or similar). I can’t track those yet, so add it in Betbooks if you want it.`);
  }
  if (!bets.length) {
    if (!skipped.length) await say(chat, 'I couldn’t find a bet in that. Send a tip as text, or a screenshot of a bet slip.');
    return false;
  }
  recordTip(link.user_id); // one read, however many bets are in the post
  const wantsAuto = !!db.prepare('SELECT auto_add FROM telegram_links WHERE user_id = ?').get(link.user_id)?.auto_add;
  // Automatic adding means automatic: the bet goes straight in with an Undo button. If the reader wasn't
  // sure, it still goes in, with a note to check it.
  const auto = wantsAuto;
  if (wantsAuto && unsure) {
    await say(chat, oddsOrder
      ? 'I’m adding these now, but the unit sizes look the wrong way round for the prices (longer prices usually get smaller stakes). Please check them, and tap Undo or fix it in the app if I got it wrong.'
      : 'I’m adding this now, but I’m not completely sure I read it right. Please check it, and tap Undo or fix it in the app if I got it wrong.');
  }
  if (bets.length > 1) await say(chat, auto
    ? `I found ${bets.length} separate bets in that.`
    : `I found ${bets.length} separate bets in that. I'll ask about each one.`);
  for (let i = 0; i < bets.length; i++) {
    const bet = { ...bets[i], stake: 0 }; // the tipster's money stake isn't yours (their units are kept)
    const id = nanoid(12);
    db.prepare(`INSERT INTO telegram_tips (id, user_id, chat_id, bet, status, created_at, source) VALUES (?, ?, ?, ?, 'asking', ?, ?)`)
      .run(id, link.user_id, chat, JSON.stringify(bet), Date.now(), source);
    if (auto) {
      // Straight in; a stake question only if there's nothing to size it by.
      await finishOrAsk(tipById(id));
      continue;
    }
    const head = bets.length > 1 ? `Track this bet? (${i + 1} of ${bets.length})` : 'Track this bet?';
    const sent = await say(chat, `${head}\n\n${describe(bet, stakeLine(link.user_id, bet))}`, { reply_markup: KB(id) });
    if (sent?.message_id) db.prepare('UPDATE telegram_tips SET prompt_message_id = ? WHERE id = ?').run(sent.message_id, id);
    else db.prepare(`DELETE FROM telegram_tips WHERE id = ?`).run(id); // couldn't reach them: nothing to answer
    if (i === 0 && !sent?.message_id) return null;
  }
  // Free accounts: say when the allowance is nearly or fully used, so the limit is never a surprise.
  const left = telegramAllowance(link.user_id);
  if (!left.unlimited && left.remaining <= 1) {
    const n = proNudge(left.remaining === 1 ? 'one-left' : 'last');
    await say(chat, n.text, n.extra);
  }
  return true;
}

// A plain number after "Yes" is the odds or stake we asked for.
async function handleAnswer(link, msg) {
  const chat = String(msg.chat.id);
  // A reply to one of the bot's questions goes to that bet; a plain number goes to the one
  // asked about first (answers usually come in the order the questions were asked).
  const replyTo = msg.reply_to_message?.message_id;
  let tip = replyTo
    ? db.prepare(`SELECT * FROM telegram_tips WHERE chat_id = ? AND ask_message_id = ? AND status = 'asking' AND awaiting IS NOT NULL`).get(chat, replyTo)
    : null;
  if (!tip) tip = db.prepare(`SELECT * FROM telegram_tips WHERE chat_id = ? AND status = 'asking' AND awaiting IS NOT NULL ORDER BY asked_at ASC, rowid ASC LIMIT 1`).get(chat);
  if (!tip) return false;
  const text = (msg.text || '').trim();
  const s = parseStakeText(text);
  if (!s) return false;
  const st = settingsOf(tip.user_id);
  const size = Number(st.staking?.unitSize) || 0;
  const stake = s.units && size > 0 ? Math.round(s.value * size * 100) / 100 : s.value;
  await finishOrAsk(tip, { stake });
  return true;
}

// ---- commands -----------------------------------------------------------------------------
const HELP = 'Send me a tip as text, or a screenshot of a bet slip, and I’ll add it to Betbooks as a pending bet. Tap Undo if I read it wrongly. If you’d rather be asked “Track this bet?” first, send /auto off.\n\nIf a post has several bets with their own unit sizes (like 1.5u and 0.25u), I’ll add each one and use that many of your units.\n\nIn a group you’re allowed to add me to, reply to a tip with /track and I’ll add it for you privately.\n\nIf you’d like me to ask you to settle tracked bets that are still open (Won, Lost or Void), send /reminders on. They’re off unless you ask.\n\n/stop disconnects this chat.';

// The short hello sent when someone connects. /help has the longer version.
export const welcomeText = (username, freeReads = null) =>
  `Connected to ${username || 'your Betbooks account'} ✅\n\n` +
  'Here’s what I do:\n\n' +
  '📩 Send me a tip as text, or a screenshot of a bet slip, and I’ll add it to your Betbooks as a pending bet.\n' +
  '↩️ Read it wrong? Tap Undo, or fix it in the app.\n' +
  '👥 In a group, reply to a tip with /track and I’ll add it for you privately.\n\n' +
  (freeReads ? `🎁 Free accounts get ${freeReads} tip reads a month. Pro is unlimited.\n\n` : '') +
  'Try it now: send me a tip.\n\n' +
  '/help for more · /stop to disconnect';

export function missedFor(userId, limit = 50) {
  return db.prepare(`SELECT id, bet, created_at FROM telegram_tips WHERE user_id = ? AND status = 'missed' ORDER BY created_at DESC LIMIT ?`)
    .all(userId, limit)
    .map((r) => { const b = JSON.parse(r.bet); return { id: r.id, selection: b.selection, event: b.event, sport: b.sport, odds: b.odds, at: r.created_at }; });
}

async function command(cmd, arg, msg, link) {
  const chat = String(msg.chat.id);
  if (cmd === '/start' && arg) {
    const row = db.prepare('SELECT * FROM telegram_link_tokens WHERE token = ? AND expires_at > ?').get(arg, Date.now());
    if (!row) { await say(chat, 'That link has expired. Open Betbooks → You → Telegram and tap Connect again.'); return; }
    db.prepare('DELETE FROM telegram_links WHERE chat_id = ? OR user_id = ?').run(chat, row.user_id);
    const name = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.from?.username || '';
    // Settle reminders are opt-in (/reminders on): nobody gets nudged about open bets unless they ask.
    db.prepare('INSERT INTO telegram_links (user_id, chat_id, name, linked_at, reminders) VALUES (?, ?, ?, ?, 0)').run(row.user_id, chat, name, new Date().toISOString());
    db.prepare('DELETE FROM telegram_link_tokens WHERE user_id = ?').run(row.user_id);
    const who = db.prepare('SELECT username FROM users WHERE id = ?').get(row.user_id);
    const allowance = telegramAllowance(row.user_id);
    await say(chat, welcomeText(who?.username, allowance.unlimited ? null : allowance.limit));
    return;
  }
  if (!link) {
    await say(chat, 'Hi! I’m the Betbooks bot. To connect, open Betbooks → You → Telegram and tap Connect.');
    return;
  }
  if (cmd === '/missed') {
    const list = missedFor(link.user_id, 10);
    if (!list.length) { await say(chat, 'No missed tips. Nice work.'); return; }
    await say(chat, `Tips you didn’t answer (not placed):\n\n${list.map((t) => `• ${t.selection}${t.odds > 1 ? ` @ ${t.odds}` : ''} (${dayLabel(t.at)})`).join('\n')}`);
    return;
  }
  if (cmd === '/auto') {
    const row = db.prepare('SELECT auto_add FROM telegram_links WHERE chat_id = ?').get(chat);
    const want = /^(on|yes)$/i.test(arg) ? 1 : /^(off|no)$/i.test(arg) ? 0 : row.auto_add ? 0 : 1;
    db.prepare('UPDATE telegram_links SET auto_add = ? WHERE chat_id = ?').run(want, chat);
    await say(chat, want ? 'Tips are now added straight away. Tap Undo on any that I read wrongly.' : 'I’ll ask “Track this bet?” before adding a tip.');
    return;
  }
  if (cmd === '/reminders') {
    const row = db.prepare('SELECT reminders FROM telegram_links WHERE chat_id = ?').get(chat);
    const want = /^(on|yes)$/i.test(arg) ? 1 : /^(off|no)$/i.test(arg) ? 0 : row.reminders ? 0 : 1; // no argument: flip it
    db.prepare('UPDATE telegram_links SET reminders = ? WHERE chat_id = ?').run(want, chat);
    await say(chat, want ? 'Settle reminders are on. I’ll ask you to settle tracked bets that are still open.' : 'Settle reminders are off. You can still settle bets in the app.');
    return;
  }
  if (cmd === '/track') { await say(chat, 'Use /track in a group: reply to a tip there with /track. Here in this chat, just send me the tip.'); return; }
  if (cmd === '/stop') {
    db.prepare('DELETE FROM telegram_links WHERE chat_id = ?').run(chat);
    await say(chat, 'Disconnected. You can reconnect any time from Betbooks → You → Telegram.');
    return;
  }
  await say(chat, HELP);
}

// ---- button presses -------------------------------------------------------------------------
async function callback(q) {
  if (String(q.data || '').startsWith('s:')) return settleCallback(q);
  const chat = String(q.message?.chat?.id || '');
  const [act, id] = String(q.data || '').split(':');
  const tip = id ? tipById(id) : null;
  const ack = (text) => tg('answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text } : {}) }).catch(() => {});
  if (!tip || tip.chat_id !== chat) { await ack('That tip is no longer available.'); return; }
  if (act === 'u') {
    const bet = tip.bet_id ? db.prepare('SELECT * FROM bets WHERE id = ? AND user_id = ?').get(tip.bet_id, tip.user_id) : null;
    if (tip.status !== 'tracked' || !bet) { await ack('Already removed.'); return; }
    if (bet.status !== 'pending') { await ack('That bet is already settled. Delete it in the app if you need to.'); return; }
    db.prepare('DELETE FROM bets WHERE id = ?').run(bet.id);
    db.prepare(`UPDATE telegram_tips SET status = 'undone', bet_id = NULL WHERE id = ?`).run(tip.id);
    await ack('Removed');
    await editText(chat, tip.prompt_message_id, `↩️ Removed\n\n${describe(JSON.parse(tip.bet), '')}`);
    return;
  }
  if (tip.status !== 'asking') {
    await ack(tip.status === 'missed' ? 'Too late: it was logged as not placed.' : 'Already answered.');
    return;
  }
  if (act === 'n') {
    db.prepare(`UPDATE telegram_tips SET status = 'declined', awaiting = NULL, answered_at = ? WHERE id = ?`).run(Date.now(), tip.id);
    await ack('Not tracked');
    await editText(chat, tip.prompt_message_id, `❌ Not tracked\n\n${describe(JSON.parse(tip.bet), '')}`);
    return;
  }
  if (act === 'y') {
    await ack();
    if (tip.awaiting) return; // already asked for the missing detail
    await finishOrAsk(tip);
  }
}

// ---- /track in a group -----------------------------------------------------------------------
// In a group, reply to a tip with /track. The question goes to the person's private chat
// with the bot (so nothing about their tracking appears in the group); the group only
// gets a 👀 reaction. People are matched by their Telegram user id, which is also the id of
// their private chat with the bot.
async function trackFromGroup(msg) {
  const group = msg.chat.id;
  const userId = msg.from?.id;
  const hint = (text) => say(group, text, { reply_to_message_id: msg.message_id });
  const orig = msg.reply_to_message;
  if (!userId || msg.from?.is_bot) return;
  const link = linkOf(userId);
  if (!link) { await hint(`To track tips, connect first: open @${botUsername() || 'the bot'} privately and follow the steps in Betbooks → You → Telegram.`); return; }
  if (!orig) { await hint('Reply to the tip you want to track with /track.'); return; }
  const source = `${group}:${orig.message_id}`;
  const dup = db.prepare(`SELECT 1 x FROM telegram_tips WHERE user_id = ? AND source = ? AND status IN ('asking','tracked')`).get(link.user_id, source);
  if (dup) { await say(String(userId), 'You’ve already sent that tip to me.'); return; }
  const sent = await handleTip(link, {
    chat: { id: userId },
    text: orig.text, caption: orig.caption, photo: orig.photo, document: orig.document,
  }, source);
  if (sent === true) await react(group, msg.message_id, '👀');
  else if (sent === null) await hint(`I couldn’t message you. Open @${botUsername() || 'the bot'} and tap Start, then try again.`);
}

// ---- entry point -----------------------------------------------------------------------------
const seen = new Set();
export async function handleUpdate(update) {
  if (update?.update_id != null) {
    if (seen.has(update.update_id)) return; // Telegram redelivers when we're slow
    seen.add(update.update_id);
    if (seen.size > 500) seen.delete(seen.values().next().value);
  }
  if (update.callback_query) { await callback(update.callback_query); return; }
  const msg = update.message;
  if (!msg) return;
  const text = (msg.text || '').trim();
  const m = text.match(/^(\/\w+)(?:@(\w+))?(?:\s+(.*))?$/);
  // A command meant for a different bot isn't ours to answer.
  if (m?.[2] && botUsername() && m[2].toLowerCase() !== botUsername().toLowerCase()) return;

  if (msg.chat?.type === 'group' || msg.chat?.type === 'supergroup') {
    if (m && m[1].toLowerCase() === '/track') await trackFromGroup(msg);
    return; // anything else said in a group is none of our business
  }
  if (msg.chat?.type !== 'private') return;

  const link = linkOf(msg.chat.id);
  if (m) { await command(m[1].toLowerCase(), (m[3] || '').trim(), msg, link); return; }
  if (!link) { await command('/help', '', msg, null); return; }
  if (text && await handleAnswer(link, msg)) return;
  if (msg.media_group_id && (msg.photo?.length || msg.document)) { bufferAlbum(link, msg); return; }
  await handleTip(link, msg);
}

// An album (several pictures sent together) reaches us as one message per picture, all sharing a
// media_group_id, with the caption on just one of them. Gather them, then read the lot as ONE post.
const albums = new Map(); // 'chat:group' -> { msgs, timer }
export const ALBUM_WAIT_MS = Number(process.env.TELEGRAM_ALBUM_WAIT_MS) || 1500;
function bufferAlbum(link, msg) {
  const key = `${msg.chat.id}:${msg.media_group_id}`;
  const a = albums.get(key) || { msgs: [], timer: null };
  a.msgs.push(msg);
  clearTimeout(a.timer);
  a.timer = setTimeout(() => {
    albums.delete(key);
    const msgs = a.msgs.slice().sort((x, y) => x.message_id - y.message_id); // the order they were sent
    const first = msgs[0];
    const caption = msgs.map((x) => x.caption || '').find((c) => c.trim()) || '';
    const fileIds = msgs.map((x) => (x.photo?.length ? x.photo[x.photo.length - 1].file_id
      : /^image\/(jpeg|png|webp|gif)$/.test(x.document?.mime_type || '') ? x.document.file_id : null)).filter(Boolean);
    handleTip(link, { ...first, caption, text: undefined, _fileIds: fileIds })
      .catch((e) => console.error('[telegram] album failed:', e));
  }, ALBUM_WAIT_MS);
  albums.set(key, a);
}

// ---- settle reminders ----------------------------------------------------------------------
// A bet tracked from Telegram that is still open after a while gets a message with
// Won / Lost / Void buttons. Settling here sets the same return the app would.
const LABEL = { won: 'Won', lost: 'Lost', void: 'Void', placed: 'Placed' };
const CODE = { w: 'won', l: 'lost', v: 'void', p: 'placed' };

function settleKb(bet) {
  const row1 = [{ text: '✅ Won', callback_data: `s:w:${bet.id}` }];
  if (bet.each_way) row1.push({ text: '🟡 Placed', callback_data: `s:p:${bet.id}` });
  row1.push({ text: '❌ Lost', callback_data: `s:l:${bet.id}` });
  return { inline_keyboard: [row1, [
    { text: '↩️ Void', callback_data: `s:v:${bet.id}` },
    { text: '⏳ Not yet', callback_data: `s:n:${bet.id}` },
  ]] };
}

// "22-8" means no messages from 22:00 to 08:00 in the configured time zone.
export function quietNow(now) {
  const [from, to] = String(config.telegram.quietHours).split('-').map(Number);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) return false;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: config.telegram.timezone }).format(new Date(now)));
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

export async function remindSettle(now = Date.now()) {
  if (quietNow(now)) return 0;
  const first = config.telegram.remindFirstHours * 3600_000;
  const repeat = config.telegram.remindRepeatHours * 3600_000;
  const rows = db.prepare(
    `SELECT b.*, l.chat_id AS chat, r.count AS rcount, r.last_at AS rlast
       FROM bets b
       JOIN telegram_links l ON l.user_id = b.user_id AND l.reminders = 1
  LEFT JOIN telegram_reminders r ON r.bet_id = b.id
      WHERE b.status = 'pending' AND b.tags LIKE '%"telegram"%' AND b.odds > 1
      ORDER BY b.created_at`
  ).all();
  const perChat = new Map();
  let sent = 0;
  for (const b of rows) {
    const age = now - Date.parse(b.created_at);
    if (age < first || age > 14 * 86400000) continue;
    if (b.rcount != null && (b.rcount >= 3 || now - b.rlast < repeat)) continue;
    const n = perChat.get(b.chat) || 0;
    if (n >= 5) continue; // a few at a time; the rest follow on later sweeps
    perChat.set(b.chat, n + 1);
    const st = settingsOf(b.user_id);
    const meta = [b.sport, b.event].filter(Boolean).join(' · ');
    const text = `Settle this bet?\n\n${b.selection}${meta ? `\n${meta}` : ''}\nOdds ${b.odds} · Stake ${money(b.stake, st.currency)}\nTracked ${dayLabel(Date.parse(b.created_at))}`;
    const res = await say(b.chat, text, { reply_markup: settleKb(b) });
    if (!res) continue; // couldn't reach them: try again next time
    db.prepare(`INSERT INTO telegram_reminders (bet_id, count, last_at) VALUES (?, 1, ?)
                ON CONFLICT(bet_id) DO UPDATE SET count = count + 1, last_at = excluded.last_at`).run(b.id, now);
    sent++;
  }
  return sent;
}

async function settleCallback(q) {
  const chat = String(q.message?.chat?.id || '');
  const messageId = q.message?.message_id;
  const [, code, betId] = String(q.data).split(':');
  const ack = (text) => tg('answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text } : {}) }).catch(() => {});
  const link = linkOf(chat);
  const bet = betId ? db.prepare('SELECT * FROM bets WHERE id = ?').get(betId) : null;
  if (!link || !bet || bet.user_id !== link.user_id) { await ack('That bet is no longer available.'); return; }
  const st = settingsOf(bet.user_id);
  if (bet.status !== 'pending') {
    await ack('Already settled.');
    await editText(chat, messageId, `Already settled in the app: ${bet.selection} (${bet.status})`);
    return;
  }
  if (code === 'n') {
    db.prepare(`INSERT INTO telegram_reminders (bet_id, count, last_at) VALUES (?, 1, ?)
                ON CONFLICT(bet_id) DO UPDATE SET last_at = excluded.last_at`).run(bet.id, Date.now());
    await ack('OK');
    await editText(chat, messageId, `⏳ Still open: ${bet.selection}\nI’ll ask again later.`);
    return;
  }
  const status = CODE[code];
  if (!status || (status === 'placed' && !bet.each_way)) { await ack(); return; }
  if ((status === 'won' || status === 'placed') && !(bet.odds > 1)) { await ack('Add the odds in the app first.'); return; }
  const payout = settlePayout(bet, status);
  db.prepare('UPDATE bets SET status = ?, payout = ?, updated_at = ? WHERE id = ?').run(status, payout, new Date().toISOString(), bet.id);
  const profit = Math.round((payout - bet.stake) * 100) / 100;
  await ack(`Marked ${LABEL[status].toLowerCase()}`);
  await editText(chat, messageId,
    `${status === 'won' || status === 'placed' ? '✅' : status === 'lost' ? '❌' : '↩️'} Marked ${LABEL[status].toLowerCase()}\n\n${bet.selection}\nReturn ${money(payout, st.currency)} · ${profit >= 0 ? 'Profit' : 'Loss'} ${money(Math.abs(profit), st.currency)}`);
}

// ---- tips nobody answered ---------------------------------------------------------------------
// Run every minute. An unanswered tip is logged as not placed, its message is closed off,
// and the chat gets one note per sweep pointing at /missed.
export async function expireTips(now = Date.now()) {
  const old = db.prepare(`SELECT * FROM telegram_tips WHERE status = 'asking' AND created_at < ?`).all(now - ttlMs());
  const perChat = new Map();
  for (const tip of old) {
    db.prepare(`UPDATE telegram_tips SET status = 'missed', awaiting = NULL, answered_at = ? WHERE id = ?`).run(now, tip.id);
    await editText(tip.chat_id, tip.prompt_message_id, `⏰ Not tracked (no answer in time)\n\n${describe(JSON.parse(tip.bet), '')}`);
    perChat.set(tip.chat_id, (perChat.get(tip.chat_id) || 0) + 1);
  }
  for (const [chat, n] of perChat) {
    await say(chat, `${n} tip${n === 1 ? '' : 's'} went unanswered and ${n === 1 ? 'was' : 'were'} logged as not placed. Send /missed to see ${n === 1 ? 'it' : 'them'}.`);
  }
  return old.length;
}
