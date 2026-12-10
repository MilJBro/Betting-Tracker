// Web Push: notifications to phones/browsers that turned them on (installed iPhone
// app on iOS 16.4+, Android, desktop). The VAPID key pair is made once and kept in
// the database, so there is nothing to set up; set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY
// to use your own instead.
import * as webpush from 'web-push';
import { db } from './db.js';
import { quietNow } from './telegramBot.js';

function loadKeys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  }
  const get = (k) => db.prepare('SELECT value FROM app_kv WHERE key = ?').get(k)?.value;
  let publicKey = get('vapid_public');
  let privateKey = get('vapid_private');
  if (!publicKey || !privateKey) {
    ({ publicKey, privateKey } = webpush.generateVAPIDKeys());
    const put = db.prepare('INSERT OR REPLACE INTO app_kv (key, value) VALUES (?, ?)');
    put.run('vapid_public', publicKey);
    put.run('vapid_private', privateKey);
  }
  return { publicKey, privateKey };
}

const keys = loadKeys();
export const vapidPublicKey = keys.publicKey;
webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://betbooks.co.uk', keys.publicKey, keys.privateKey);

// Replaceable in tests so nothing real is ever sent.
let sender = (sub, payload) => webpush.sendNotification(sub, payload, { TTL: 6 * 3600 });
export const setPushSender = (fn) => { sender = fn; };

export const hasPush = (userId) =>
  !!db.prepare('SELECT 1 FROM push_subscriptions WHERE user_id = ? LIMIT 1').get(userId);

// Sends to every device the user has on. Dead subscriptions (uninstalled app,
// revoked permission) are removed. Resolves to how many devices accepted it.
export async function pushToUser(userId, { title, body, url = '/', tag }) {
  const subs = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').all(userId);
  const payload = JSON.stringify({ title, body, url, tag });
  let ok = 0;
  for (const s of subs) {
    try {
      await sender({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      ok++;
    } catch (e) {
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(s.id);
      } else {
        console.error('[push] send failed:', e?.statusCode || e?.message);
      }
    }
  }
  return ok;
}

// One friendly nudge a day (at most) for people with bets that have been open a
// while, to anyone with reminders on. Not during quiet hours.
const OPEN_AFTER_MS = 12 * 3600_000;
const GAP_MS = 22 * 3600_000;
export async function remindOpenBets(now = Date.now()) {
  if (quietNow(now)) return 0;
  const users = db.prepare(
    `SELECT DISTINCT s.user_id FROM push_subscriptions s WHERE s.reminders = 1`
  ).all();
  let sent = 0;
  for (const { user_id: uid } of users) {
    const last = db.prepare('SELECT last_at FROM push_state WHERE user_id = ?').get(uid)?.last_at || 0;
    if (now - last < GAP_MS) continue;
    const open = db.prepare(
      `SELECT COUNT(*) AS n FROM bets WHERE user_id = ? AND status = 'pending' AND created_at < ? AND created_at > ?`
    ).get(uid, new Date(now - OPEN_AFTER_MS).toISOString(), new Date(now - 30 * 86400000).toISOString()).n;
    if (!open) continue;
    const ok = await pushToUser(uid, {
      title: 'Settle your bets',
      body: open === 1 ? 'You have a bet that’s still open. Tap to settle it.' : `You have ${open} bets that are still open. Tap to settle them.`,
      url: '/bets',
      tag: 'settle',
    });
    if (ok) {
      db.prepare('INSERT INTO push_state (user_id, last_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET last_at = excluded.last_at').run(uid, now);
      sent++;
    }
  }
  return sent;
}
