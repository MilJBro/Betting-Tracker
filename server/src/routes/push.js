import { Router } from 'express';
import { nanoid } from 'nanoid';
import { db } from '../lib/db.js';
import { requireAuth } from '../lib/auth.js';
import { vapidPublicKey, pushToUser } from '../lib/push.js';

const router = Router();
router.use(requireAuth);

// The public key the browser needs to subscribe.
router.get('/key', (_req, res) => res.json({ key: vapidPublicKey }));

// Is this device already subscribed (and are reminders on)?
router.get('/status', (req, res) => {
  const endpoint = String(req.query.endpoint || '');
  const row = endpoint
    ? db.prepare('SELECT reminders FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').get(req.userId, endpoint)
    : null;
  res.json({ subscribed: !!row, reminders: !!row?.reminders });
});

router.post('/subscribe', (req, res) => {
  const { endpoint, keys } = req.body?.subscription || {};
  if (typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !keys?.p256dh || !keys?.auth) {
    return res.status(400).json({ error: 'That doesn’t look like a notification subscription.' });
  }
  // One device = one row. If it was another account's, it's now this one's.
  db.prepare(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, reminders, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, reminders = 1`
  ).run(nanoid(), req.userId, endpoint, String(keys.p256dh), String(keys.auth), Date.now());
  res.json({ ok: true });
});

router.post('/unsubscribe', (req, res) => {
  const endpoint = String(req.body?.endpoint || '');
  if (endpoint) db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(req.userId, endpoint);
  res.json({ ok: true });
});

router.post('/test', async (req, res) => {
  const n = await pushToUser(req.userId, { title: 'Betbooks', body: 'Notifications are on. You’ll get a nudge when bets need settling.', url: '/bets', tag: 'test' });
  if (!n) return res.status(409).json({ error: 'No device is set up for notifications yet.' });
  res.json({ ok: true, devices: n });
});

export default router;
