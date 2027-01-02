import { Router } from 'express';
import { nanoid } from 'nanoid';
import { db } from '../lib/db.js';
import { config } from '../lib/config.js';
import { requireAuth } from '../lib/auth.js';
import { telegramEnabled, botUsername, webhookSecret } from '../lib/telegram.js';
import { handleUpdate, missedFor } from '../lib/telegramBot.js';
import { telegramAllowance } from '../lib/plan.js';

const router = Router();

// Telegram calls this for every message to the bot. Answer straight away and do the
// slow work (reading the tip) afterwards, so Telegram doesn't time out and resend.
router.post('/webhook', (req, res) => {
  if (!telegramEnabled || req.get('x-telegram-bot-api-secret-token') !== webhookSecret) return res.sendStatus(401);
  res.sendStatus(200);
  // Remembered while it runs, so a restart (a new version going live) can wait for it instead of losing the tip.
  const job = handleUpdate(req.body || {}).catch((e) => console.error('[telegram] update failed:', e)).finally(() => inFlight.delete(job));
  inFlight.add(job);
});

const inFlight = new Set();
// Resolves when every tip being read has finished, or after `ms`, whichever is first.
export function telegramIdle(ms = 25_000) {
  if (!inFlight.size) return Promise.resolve();
  return Promise.race([Promise.allSettled([...inFlight]), new Promise((r) => setTimeout(r, ms).unref?.())]);
}

// ---- signed-in: connect, status, missed tips ------------------------------------------------
router.use(requireAuth);

router.get('/status', (req, res) => {
  if (!telegramEnabled) return res.json({ enabled: false });
  const link = db.prepare('SELECT name, linked_at, reminders, auto_add FROM telegram_links WHERE user_id = ?').get(req.userId);
  const since = Date.now() - 30 * 86400000;
  const missed = db.prepare(`SELECT COUNT(*) n FROM telegram_tips WHERE user_id = ? AND status = 'missed' AND created_at > ?`).get(req.userId, since).n;
  res.json({
    enabled: true,
    bot: botUsername(),
    linked: !!link,
    name: link?.name || '',
    reminders: !!link?.reminders,
    autoAdd: !!link?.auto_add,
    missed,
    allowance: telegramAllowance(req.userId), // free accounts: { used, limit, remaining }
    ttlHours: config.telegram.tipTtlHours,
  });
});

// A one-time link that opens the bot with a code; the bot ties that chat to this account.
router.post('/link', (req, res) => {
  if (!telegramEnabled || !botUsername()) return res.status(503).json({ error: 'Telegram isn’t set up yet.' });
  db.prepare('DELETE FROM telegram_link_tokens WHERE user_id = ? OR expires_at < ?').run(req.userId, Date.now());
  const token = nanoid(24);
  db.prepare('INSERT INTO telegram_link_tokens (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, req.userId, Date.now() + 15 * 60000);
  res.json({ url: `https://t.me/${botUsername()}?start=${token}` });
});

router.post('/unlink', (req, res) => {
  db.prepare('DELETE FROM telegram_links WHERE user_id = ?').run(req.userId);
  res.json({ ok: true });
});

router.post('/reminders', (req, res) => {
  const on = req.body?.on ? 1 : 0;
  db.prepare('UPDATE telegram_links SET reminders = ? WHERE user_id = ?').run(on, req.userId);
  res.json({ reminders: !!on });
});

router.post('/auto', (req, res) => {
  const on = req.body?.on ? 1 : 0;
  db.prepare('UPDATE telegram_links SET auto_add = ? WHERE user_id = ?').run(on, req.userId);
  res.json({ autoAdd: !!on });
});

router.get('/missed', (req, res) => {
  res.json({ missed: missedFor(req.userId, 50) });
});

router.delete('/missed/:id', (req, res) => {
  db.prepare(`DELETE FROM telegram_tips WHERE id = ? AND user_id = ? AND status = 'missed'`).run(req.params.id, req.userId);
  res.json({ ok: true });
});

export default router;
