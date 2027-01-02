import { createHmac } from 'node:crypto';
import { config } from './config.js';

// Thin client for the Telegram Bot API. Off unless TELEGRAM_BOT_TOKEN is set.
const { token, apiBase } = config.telegram;
export const telegramEnabled = !!token;

let botName = '';
export const botUsername = () => botName;

// Telegram echoes this back on every webhook call, so we can ignore anyone else
// who finds the URL. Derived from the server secret unless one is configured.
export const webhookSecret =
  config.telegram.webhookSecret ||
  createHmac('sha256', config.jwtSecret).update('telegram-webhook').digest('hex').slice(0, 48);

export async function tg(method, payload = {}) {
  const res = await fetch(`${apiBase}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    const err = new Error(data.description || `Telegram ${method} failed (${res.status})`);
    err.status = res.status;
    err.retryAfter = Number(data.parameters?.retry_after) || 0; // Telegram's "too many, wait N seconds"
    throw err;
  }
  return data.result;
}

// Send a message; never throws (a blocked bot or a deleted chat must not break the caller).
// A passing hiccup (a timeout, a dropped connection, Telegram saying "wait a moment" or having a bad second) is tried
// again, so a bet that was saved still gets its confirmation. A real refusal (blocked bot, deleted chat) is not retried.
const RETRY_DELAYS = [600, 2000];
const transient = (e) => e.status == null || e.status === 429 || e.status >= 500;
export async function say(chatId, text, extra = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await tg('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true, ...extra });
    } catch (e) {
      if (attempt >= RETRY_DELAYS.length || !transient(e)) {
        console.error('[telegram] send failed:', e.message);
        return null;
      }
      await new Promise((r) => setTimeout(r, Math.min(5000, Math.max(RETRY_DELAYS[attempt], (e.retryAfter || 0) * 1000))));
    }
  }
}

export async function editText(chatId, messageId, text) {
  if (!messageId) return;
  try {
    await tg('editMessageText', { chat_id: chatId, message_id: messageId, text, reply_markup: { inline_keyboard: [] } });
  } catch (e) {
    console.error('[telegram] edit failed:', e.message);
  }
}

// A small reaction on a message (👀 = "got it"). Quiet by design: no text in someone else's group.
export async function react(chatId, messageId, emoji = '👀') {
  try {
    await tg('setMessageReaction', { chat_id: chatId, message_id: messageId, reaction: [{ type: 'emoji', emoji }] });
    return true;
  } catch (e) {
    return false;
  }
}

// Download a file Telegram holds (a photo the user sent) as base64.
export async function downloadFile(fileId, maxBytes = 6_000_000) {
  const info = await tg('getFile', { file_id: fileId });
  if (!info.file_path) throw new Error('No file path');
  if (info.file_size && info.file_size > maxBytes) throw new Error('too large');
  const res = await fetch(`${apiBase}/file/bot${token}/${info.file_path}`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`file download failed (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('too large');
  const ext = String(info.file_path).split('.').pop().toLowerCase();
  const media = { png: 'image/png', webp: 'image/webp', gif: 'image/gif' }[ext] || 'image/jpeg';
  return { data: buf.toString('base64'), media };
}

// On boot: learn the bot's username (for the "Connect" link), point Telegram at our
// webhook, and register the slash-command menu. Failures are logged, never fatal.
export async function setupTelegram() {
  if (!telegramEnabled) return;
  try {
    const me = await tg('getMe');
    botName = me.username || '';
    await tg('setWebhook', {
      url: `${config.appUrl}/api/telegram/webhook`,
      secret_token: webhookSecret,
      allowed_updates: ['message', 'callback_query'],
    });
    await tg('setMyCommands', {
      commands: [
        { command: 'missed', description: 'Tips you didn’t answer' },
        { command: 'auto', description: 'Add tips straight away, or ask first' },
        { command: 'reminders', description: 'Turn settle reminders on or off' },
        { command: 'help', description: 'How this works' },
        { command: 'stop', description: 'Disconnect from Betbooks' },
      ],
    });
    // In groups the only thing the bot does is /track, used as a reply to a tip.
    await tg('setMyCommands', {
      scope: { type: 'all_group_chats' },
      commands: [{ command: 'track', description: 'Reply to a tip with this to track it' }],
    });
    console.log(`[telegram] bot @${botName} ready`);
  } catch (e) {
    console.error('[telegram] setup failed:', e.message);
  }
}
