import { Router } from 'express';
import { nanoid } from 'nanoid';
import { createHash, randomBytes } from 'node:crypto';
import { db } from '../lib/db.js';
import {
  hashPassword,
  verifyPassword,
  signToken,
  requireAuth,
} from '../lib/auth.js';
import { DEFAULT_SETTINGS } from '../lib/defaults.js';
import { config } from '../lib/config.js';
import { entitlements } from '../lib/plan.js';
import { isAdminEmail } from '../lib/admin.js';
import { cleanSource } from '../lib/source.js';
import { guestEmail, unusablePassword, usernameFromEmail } from '../lib/guests.js';
import { ensureDefaultTracker } from '../lib/trackers.js';
import { cancelAllSubscriptions } from '../lib/stripe.js';
import { sendMail, passwordResetEmail } from '../lib/mailer.js';
import {
  validateEmail,
  validateUsername,
  validatePassword,
} from '../lib/validate.js';

const router = Router();

const publicUser = (row) => ({ id: row.id, email: row.email, username: row.username, created_at: row.created_at, plan: row.plan || 'free', isAdmin: isAdminEmail(row.email), isGuest: !!row.is_guest });
const hashToken = (t) => createHash('sha256').update(t).digest('hex');

router.post('/register', (req, res) => {
  const { email, username, password, acq } = req.body || {};
  const err =
    validateEmail(email) || validateUsername(username) || validatePassword(password);
  if (err) return res.status(400).json({ error: err });

  const normEmail = email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normEmail);
  if (existing)
    return res.status(409).json({ error: 'An account with that email already exists' });

  const id = nanoid();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO users (id, email, username, password, token_version, created_at, signup_source) VALUES (?, ?, ?, ?, 0, ?, ?)'
  ).run(id, normEmail, username.trim(), hashPassword(password), now, cleanSource(acq?.ref, acq?.host));
  db.prepare('INSERT INTO settings (user_id, data) VALUES (?, ?)').run(
    id,
    JSON.stringify(DEFAULT_SETTINGS)
  );
  ensureDefaultTracker(id); // every account starts with one tracker

  const user = { id, email: normEmail, username: username.trim(), created_at: now, token_version: 0 };
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

// "Get started": an empty guest account so someone can try the app (questions, dashboard, add a bet) before they
// create an account. /upgrade turns it into a real one later, on the same row, so nothing is lost.
router.post('/guest', (req, res) => {
  const { acq } = req.body || {};
  const id = nanoid();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO users (id, email, username, password, token_version, created_at, signup_source, is_guest, guest_at) VALUES (?, ?, ?, ?, 0, ?, ?, 1, ?)'
  ).run(id, guestEmail(id), 'Guest', hashPassword(unusablePassword()), now, cleanSource(acq?.ref, acq?.host), now);
  db.prepare('INSERT INTO settings (user_id, data) VALUES (?, ?)').run(id, JSON.stringify(DEFAULT_SETTINGS));
  ensureDefaultTracker(id);
  const user = { id, email: guestEmail(id), username: 'Guest', created_at: now, token_version: 0, is_guest: 1 };
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

// Create the real account for a guest: email + password (the name is optional). Same user, same bets.
router.post('/upgrade', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  if (!row?.is_guest) return res.status(400).json({ error: 'This is already a full account.' });
  const { email, username, password } = req.body || {};
  const name = username ? String(username) : usernameFromEmail(email);
  const err = validateEmail(email) || validateUsername(name) || validatePassword(password);
  if (err) return res.status(400).json({ error: err });
  const normEmail = email.trim().toLowerCase();
  const taken = db.prepare('SELECT id FROM users WHERE email = ? AND id <> ?').get(normEmail, req.userId);
  if (taken) return res.status(409).json({ error: 'An account with that email already exists. Log in instead.' });

  const tv = row.token_version + 1;
  db.prepare('UPDATE users SET email = ?, username = ?, password = ?, is_guest = 0, token_version = ? WHERE id = ?')
    .run(normEmail, name.trim(), hashPassword(password), tv, req.userId);
  const updated = { ...row, email: normEmail, username: name.trim(), is_guest: 0, token_version: tv };
  res.json({ token: signToken(updated), user: publicUser(updated) });
});

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password)
    return res.status(400).json({ error: 'Email and password are required' });

  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(String(email).trim().toLowerCase());
  if (!row || !verifyPassword(password, row.password))
    return res.status(401).json({ error: 'Incorrect email or password' });

  res.json({ token: signToken(row), user: publicUser(row) });
});

// Tips/reminder emails on or off for the signed-in person (account emails such
// as password resets are always sent).
router.get('/email-prefs', requireAuth, (req, res) => {
  const row = db.prepare('SELECT email_optout FROM users WHERE id = ?').get(req.userId);
  res.json({ tips: !row?.email_optout });
});
router.put('/email-prefs', requireAuth, (req, res) => {
  db.prepare('UPDATE users SET email_optout = ? WHERE id = ?').run(req.body?.tips === false ? 1 : 0, req.userId);
  res.json({ tips: req.body?.tips !== false });
});

router.get('/me', requireAuth, (req, res) => {
  const row = db
    .prepare('SELECT id, email, username, created_at, plan, is_guest FROM users WHERE id = ?')
    .get(req.userId);
  if (!row) return res.status(404).json({ error: 'User not found' });
  const { is_guest: g, ...rest } = row;
  res.json({ user: { ...rest, isAdmin: isAdminEmail(row.email), isGuest: !!g }, entitlements: entitlements(req.userId) });
});

// Change password (authenticated). Requires the current password and
// re-issues a fresh token, invalidating sessions elsewhere.
router.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const err = validatePassword(newPassword);
  if (err) return res.status(400).json({ error: err });

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  if (!row || !verifyPassword(currentPassword || '', row.password))
    return res.status(401).json({ error: 'Your current password is incorrect' });

  const tv = row.token_version + 1;
  db.prepare('UPDATE users SET password = ?, token_version = ? WHERE id = ?').run(
    hashPassword(newPassword),
    tv,
    req.userId
  );
  res.json({ token: signToken({ ...row, token_version: tv }), user: publicUser(row) });
});

// Update the display name (username). Email isn't editable here (it would need
// a re-verification flow); everything else on the profile is read-only.
router.post('/profile', requireAuth, (req, res) => {
  const { username } = req.body || {};
  const err = validateUsername(username);
  if (err) return res.status(400).json({ error: err });
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  if (!row) return res.status(404).json({ error: 'Account not found' });
  const name = username.trim();
  db.prepare('UPDATE users SET username = ? WHERE id = ?').run(name, req.userId);
  res.json({ user: publicUser({ ...row, username: name }) });
});

// Log out of every device by bumping the token version.
router.post('/logout-all', requireAuth, (req, res) => {
  db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(
    req.userId
  );
  res.json({ ok: true });
});

// Request a password reset. Always responds 200 to avoid revealing whether
// an email is registered.
router.post('/forgot-password', async (req, res) => {
  const { email } = req.body || {};
  const generic = {
    ok: true,
    message: 'If that email is registered, a reset link is on its way.',
  };
  if (validateEmail(email)) return res.json(generic);

  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.trim().toLowerCase());
  if (row) {
    const token = randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1 hour
    db.prepare('UPDATE users SET reset_token = ?, reset_expires = ? WHERE id = ?').run(
      hashToken(token),
      expires,
      row.id
    );
    const resetUrl = `${config.appUrl}/reset-password?token=${token}`;
    const mail = passwordResetEmail(resetUrl);
    await sendMail({ to: row.email, ...mail });
    // In development (no SMTP), surface the link so the flow is testable.
    if (!config.isProd && !config.smtp.host) return res.json({ ...generic, devResetUrl: resetUrl });
  }
  res.json(generic);
});

// Complete a password reset using the emailed token.
router.post('/reset-password', (req, res) => {
  const { token, newPassword } = req.body || {};
  const err = validatePassword(newPassword);
  if (err) return res.status(400).json({ error: err });
  if (!token) return res.status(400).json({ error: 'Reset token is required' });

  const row = db
    .prepare('SELECT * FROM users WHERE reset_token = ?')
    .get(hashToken(token));
  if (!row || !row.reset_expires || new Date(row.reset_expires) < new Date())
    return res.status(400).json({ error: 'This reset link is invalid or has expired' });

  db.prepare(
    'UPDATE users SET password = ?, reset_token = NULL, reset_expires = NULL, token_version = token_version + 1 WHERE id = ?'
  ).run(hashPassword(newPassword), row.id);
  res.json({ ok: true, message: 'Password updated — you can now log in.' });
});

// Export all of the user's data as JSON.
router.get('/export', requireAuth, (req, res) => {
  const user = db
    .prepare('SELECT id, email, username, created_at FROM users WHERE id = ?')
    .get(req.userId);
  const bets = db
    .prepare('SELECT * FROM bets WHERE user_id = ? ORDER BY placed_at')
    .all(req.userId)
    .map((b) => ({ ...b, tags: b.tags ? JSON.parse(b.tags) : [] }));
  const settingsRow = db.prepare('SELECT data FROM settings WHERE user_id = ?').get(req.userId);
  res.setHeader('Content-Disposition', 'attachment; filename="betbooks-export.json"');
  res.json({
    exportedAt: new Date().toISOString(),
    user,
    settings: settingsRow ? JSON.parse(settingsRow.data) : null,
    bets,
  });
});

// Delete the account and everything attached to it (bets, settings, share).
router.delete('/account', requireAuth, async (req, res) => {
  const { password } = req.body || {};
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  if (!row) return res.status(404).json({ error: 'User not found' });
  if (!verifyPassword(password || '', row.password))
    return res.status(401).json({ error: 'Password is incorrect' });
  // Stop billing first. If Stripe can't cancel, keep the account so the person
  // isn't left paying for something they can no longer reach.
  try {
    await cancelAllSubscriptions(row.stripe_customer_id);
  } catch (e) {
    console.error('[account delete] could not cancel subscription:', e.message);
    return res.status(502).json({
      error: 'We couldn’t cancel your subscription, so your account has not been deleted. Please try again in a minute.',
    });
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(req.userId); // cascades
  res.json({ ok: true });
});

export default router;
