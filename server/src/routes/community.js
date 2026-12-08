import { Router } from 'express';
import { db } from '../lib/db.js';
import { requireAuth } from '../lib/auth.js';
import { buildPublicProfile } from '../lib/publicProfile.js';

const router = Router();
router.use(requireAuth);

const MAX_FOLLOWING = 200;
const DIRECTORY_LIMIT = 200;
const MIN_RANKED = 10; // settled bets needed to appear on the leaderboard
const FEED_DAYS = 30;
const FEED_LIMIT = 60;

// Building a profile means crunching someone's whole bet history, so reuse it
// for a short while rather than recomputing on every poll.
const memo = new Map();
function profileOf(share, fresh = false) {
  if (fresh) return buildPublicProfile(share);
  const hit = memo.get(share.public_id);
  if (hit && Date.now() - hit.at < 20_000) return hit.value;
  const value = buildPublicProfile(share);
  memo.set(share.public_id, { at: Date.now(), value });
  if (memo.size > 500) memo.delete(memo.keys().next().value);
  return value;
}

const liveShare = (publicId) =>
  db.prepare('SELECT * FROM shares WHERE public_id = ? AND enabled = 1 AND blocked = 0').get(publicId);

const followerCounts = () => {
  const m = new Map();
  for (const r of db.prepare('SELECT followed_id id, COUNT(*) n FROM follows GROUP BY followed_id').all()) m.set(r.id, r.n);
  return m;
};

// One row of the directory / following list.
function entryFor(share, counts, followingIds, me) {
  const built = profileOf(share);
  const p = built.profile;
  const form = built.sharesBets
    ? p.recent.filter((b) => ['won', 'lost', 'placed', 'cashout'].includes(b.status)).slice(0, 5).map((b) => (b.status === 'lost' ? 'L' : 'W'))
    : [];
  const settled = p.stats.settledBets;
  return {
    publicId: share.public_id,
    name: p.displayName,
    bets: p.stats.totalBets,
    settled,
    roi: p.stats.roi,
    profit: p.stats.netProfit,
    profitU: p.stats.netProfitU,
    winRate: p.stats.winRate,
    ranked: settled >= MIN_RANKED && p.stats.roi != null,
    form,
    currency: p.currency,
    staking: p.staking,
    followers: counts.get(share.user_id) || 0,
    following: followingIds.has(share.user_id),
    you: share.user_id === me,
    joinedAt: share.created_at,
  };
}

// ---- Directory / leaderboard ----------------------------------------------------
router.get('/directory', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 40);
  const sort = ['roi', 'profit', 'followers', 'new'].includes(req.query.sort) ? req.query.sort : 'roi';
  const shares = db
    .prepare(`SELECT * FROM shares WHERE enabled = 1 AND listed = 1 AND blocked = 0 ORDER BY created_at DESC LIMIT ?`)
    .all(DIRECTORY_LIMIT);
  const counts = followerCounts();
  const following = new Set(db.prepare('SELECT followed_id id FROM follows WHERE follower_id = ?').all(req.userId).map((r) => r.id));
  let rows = shares.map((s) => entryFor(s, counts, following, req.userId));
  if (q) rows = rows.filter((r) => r.name.toLowerCase().includes(q));
  const num = (v) => (v == null ? -Infinity : v);
  rows.sort((a, b) => {
    if (sort === 'new') return String(b.joinedAt).localeCompare(String(a.joinedAt));
    if (sort === 'followers') return b.followers - a.followers || num(b.roi) - num(a.roi);
    if (sort === 'profit') return (b.ranked - a.ranked) || num(b.profit) - num(a.profit);
    return (b.ranked - a.ranked) || num(b.roi) - num(a.roi); // roi: ranked people first
  });
  res.json({ minRanked: MIN_RANKED, people: rows.map((r) => ({ ...r, joinedAt: undefined })) });
});

// ---- Follow / unfollow -----------------------------------------------------------
router.post('/follow/:publicId', (req, res) => {
  const share = liveShare(req.params.publicId);
  if (!share) return res.status(404).json({ error: 'That page isn’t available to follow.' });
  if (share.user_id === req.userId) return res.status(400).json({ error: 'You can’t follow yourself.' });
  const n = db.prepare('SELECT COUNT(*) n FROM follows WHERE follower_id = ?').get(req.userId).n;
  const already = db.prepare('SELECT 1 x FROM follows WHERE follower_id = ? AND followed_id = ?').get(req.userId, share.user_id);
  if (!already && n >= MAX_FOLLOWING) return res.status(400).json({ error: `You can follow up to ${MAX_FOLLOWING} people.` });
  db.prepare('INSERT OR IGNORE INTO follows (follower_id, followed_id, created_at) VALUES (?, ?, ?)')
    .run(req.userId, share.user_id, new Date().toISOString());
  const followers = db.prepare('SELECT COUNT(*) n FROM follows WHERE followed_id = ?').get(share.user_id).n;
  res.json({ following: true, followers });
});

router.delete('/follow/:publicId', (req, res) => {
  const share = db.prepare('SELECT user_id FROM shares WHERE public_id = ?').get(req.params.publicId);
  if (share) db.prepare('DELETE FROM follows WHERE follower_id = ? AND followed_id = ?').run(req.userId, share.user_id);
  const followers = share ? db.prepare('SELECT COUNT(*) n FROM follows WHERE followed_id = ?').get(share.user_id).n : 0;
  res.json({ following: false, followers });
});

// Is this share page one I follow? (drives the Follow button on /share/:id)
router.get('/state/:publicId', (req, res) => {
  const share = liveShare(req.params.publicId);
  if (!share) return res.json({ available: false });
  const following = !!db.prepare('SELECT 1 x FROM follows WHERE follower_id = ? AND followed_id = ?').get(req.userId, share.user_id);
  res.json({ available: true, following, you: share.user_id === req.userId });
});

// ---- Following list ----------------------------------------------------------------
router.get('/following', (req, res) => {
  const rows = db
    .prepare(`SELECT s.* FROM follows f JOIN shares s ON s.user_id = f.followed_id
              WHERE f.follower_id = ? AND s.enabled = 1 AND s.blocked = 0 ORDER BY f.created_at DESC`)
    .all(req.userId);
  const counts = followerCounts();
  const following = new Set(rows.map((s) => s.user_id));
  res.json({ people: rows.map((s) => entryFor(s, counts, following, req.userId)) });
});

// ---- Feed ---------------------------------------------------------------------------
function feedFor(userId) {
  const me = db.prepare('SELECT feed_seen_at FROM users WHERE id = ?').get(userId);
  const seen = me?.feed_seen_at || '';
  const shares = db
    .prepare(`SELECT s.*, f.created_at AS followed_at FROM follows f JOIN shares s ON s.user_id = f.followed_id
              WHERE f.follower_id = ? AND s.enabled = 1 AND s.blocked = 0`)
    .all(userId);
  const since = new Date(Date.now() - FEED_DAYS * 86400000).toISOString();
  const items = [];
  for (const s of shares) {
    const built = profileOf(s, true); // the feed must show a bet the moment it's logged
    if (!built.sharesBets) continue;
    // Only bets logged after you followed count as new, so a fresh follow doesn't
    // start with a wall of unread items.
    const floor = seen > s.followed_at ? seen : s.followed_at;
    for (const b of built.betsForFeed()) {
      if (!b.created_at || b.created_at < since) continue;
      items.push({ ...b, publicId: s.public_id, name: built.profile.displayName, currency: built.profile.currency, staking: built.profile.staking, isNew: b.created_at > floor });
    }
  }
  items.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return items.slice(0, FEED_LIMIT);
}

router.get('/feed', (req, res) => {
  const items = feedFor(req.userId);
  res.json({ items: items.map(({ created_at, ...rest }) => ({ ...rest, loggedAt: created_at })), unread: items.filter((i) => i.isNew).length });
});

router.get('/unread', (req, res) => {
  res.json({ unread: feedFor(req.userId).filter((i) => i.isNew).length });
});

router.post('/feed/seen', (req, res) => {
  db.prepare('UPDATE users SET feed_seen_at = ? WHERE id = ?').run(new Date().toISOString(), req.userId);
  res.json({ ok: true });
});

export default router;
