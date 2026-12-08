import { Router } from 'express';
import { nanoid } from 'nanoid';
import { db } from '../lib/db.js';
import { requireAuth } from '../lib/auth.js';
import { buildPublicProfile } from '../lib/publicProfile.js';
import { resolveTrackerId, getTracker } from '../lib/trackers.js';

const router = Router();

// --- Authenticated: manage your own share link ------------------------------
router.get('/me', requireAuth, (req, res) => {
  const row = db
    .prepare('SELECT public_id, enabled, tracker_id, listed, blocked FROM shares WHERE user_id = ?')
    .get(req.userId);
  if (!row) return res.json({ share: null });
  res.json({ share: { publicId: row.public_id, enabled: !!row.enabled, trackerId: row.tracker_id, listed: !!row.listed && !row.blocked, blocked: !!row.blocked } });
});

// Enable sharing (creates a link if one doesn't exist yet). The share targets
// one tracker — the active one, or the user's default.
router.post('/enable', requireAuth, (req, res) => {
  const trackerId = resolveTrackerId(req.userId, (req.body || {}).tracker_id);
  let row = db
    .prepare('SELECT public_id FROM shares WHERE user_id = ?')
    .get(req.userId);
  if (row) {
    db.prepare('UPDATE shares SET enabled = 1, tracker_id = ? WHERE user_id = ?').run(trackerId, req.userId);
  } else {
    const publicId = nanoid(10);
    db.prepare(
      'INSERT INTO shares (public_id, user_id, enabled, tracker_id, created_at) VALUES (?, ?, 1, ?, ?)'
    ).run(publicId, req.userId, trackerId, new Date().toISOString());
    row = { public_id: publicId };
  }
  res.json({ share: { publicId: row.public_id, enabled: true, trackerId } });
});

// Appear in (or leave) the community directory. Needs a live share page.
router.post('/listing', requireAuth, (req, res) => {
  const row = db.prepare('SELECT enabled, blocked FROM shares WHERE user_id = ?').get(req.userId);
  if (!row || !row.enabled) return res.status(400).json({ error: 'Create a share link first.' });
  if (row.blocked) return res.status(403).json({ error: 'Your page can’t be listed in the community. Contact support@betbooks.co.uk.' });
  const listed = req.body?.listed ? 1 : 0;
  db.prepare('UPDATE shares SET listed = ? WHERE user_id = ?').run(listed, req.userId);
  res.json({ listed: !!listed });
});

router.post('/disable', requireAuth, (req, res) => {
  // Turning sharing off also leaves the directory.
  db.prepare('UPDATE shares SET enabled = 0, listed = 0 WHERE user_id = ?').run(req.userId);
  res.json({ ok: true });
});

// --- Public: view a shared profile (no auth) --------------------------------
router.get('/public/:publicId', (req, res) => {
  const share = db
    .prepare('SELECT * FROM shares WHERE public_id = ? AND enabled = 1 AND blocked = 0')
    .get(req.params.publicId);
  if (!share)
    return res.status(404).json({ error: 'This share link is not available' });
  const { profile } = buildPublicProfile(share);
  const followers = db.prepare('SELECT COUNT(*) n FROM follows WHERE followed_id = ?').get(share.user_id).n;
  res.json({ profile: { ...profile, followers } });
});

export default router;
