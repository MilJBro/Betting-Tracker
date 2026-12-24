// Guest accounts: people trying the app before they've created an account.
import { createHash, randomBytes } from 'node:crypto';
import { db } from './db.js';
import { optionalAuth } from './auth.js';

export const GUEST_EMAIL_DOMAIN = 'guest.invalid'; // never a real mailbox (.invalid is reserved for exactly this)

export const isGuestUser = (userId) =>
  !!userId && !!db.prepare('SELECT 1 FROM users WHERE id = ? AND is_guest = 1').get(userId);

export const guestEmail = (id) => `guest-${createHash('sha256').update(id).digest('hex').slice(0, 16)}@${GUEST_EMAIL_DOMAIN}`;
export const unusablePassword = () => randomBytes(24).toString('hex');

/** Turns an email's first part into a display name that passes the username rules. */
export function usernameFromEmail(email) {
  const local = String(email || '').split('@')[0].replace(/[^\w.\- ]/g, '').trim().slice(0, 40);
  return local.length >= 2 ? local : 'Punter';
}

/** Things that need a real account (AI scans, Pro, Telegram, notifications, sharing). */
export const blockGuests = [
  optionalAuth,
  (req, res, next) => {
    if (req.userId && isGuestUser(req.userId)) {
      return res.status(403).json({ error: 'Create a free account to use this.', needAccount: true });
    }
    next();
  },
];

/** Same, but leaves some public paths open (e.g. viewing someone's shared page works for everyone). */
export const blockGuestsExcept = (...openPrefixes) => (req, res, next) =>
  openPrefixes.some((p) => req.path.startsWith(p)) ? next() : blockGuests[0](req, res, (e) => (e ? next(e) : blockGuests[1](req, res, next)));

/** Guest accounts nobody ever added a bet to are just clutter after a month. */
export function purgeStaleGuests(now = Date.now(), days = 30) {
  const cutoff = new Date(now - days * 24 * 3600 * 1000).toISOString();
  return db.prepare(
    `DELETE FROM users WHERE is_guest = 1 AND created_at < ? AND id NOT IN (SELECT DISTINCT user_id FROM bets)`
  ).run(cutoff).changes;
}
