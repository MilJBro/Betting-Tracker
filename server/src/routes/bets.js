import { Router } from 'express';
import { nanoid } from 'nanoid';
import { db } from '../lib/db.js';
import { requireAuth } from '../lib/auth.js';
import { isPro, requirePro } from '../lib/plan.js';
import { resolveTrackerId, getTracker } from '../lib/trackers.js';
import { multiTypeFor } from '../lib/betTypes.js';
import { computeStats, computeAnalytics, analyticsPreview } from '../lib/stats.js';
import { loadStaking, withUnits } from '../lib/units.js';
import { isGuestUser } from '../lib/guests.js';

const router = Router();
router.use(requireAuth);

const STATUSES = ['pending', 'won', 'lost', 'void', 'cashout', 'placed'];

function rowToBet(row) {
  return {
    ...row,
    tags: row.tags ? JSON.parse(row.tags) : [],
    legs: row.legs ? safeJson(row.legs, []) : [],
    each_way: !!row.each_way,
  };
}

function safeJson(s, fallback) {
  try { return JSON.parse(s); } catch { return fallback; }
}

// Normalise accumulator legs into a clean [{selection, odds}] array and drop
// empties. Returns [] for a single bet.
function cleanLegs(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((l) => ({ selection: String(l?.selection || '').trim().slice(0, 200), odds: Number(l?.odds) || 0 }))
    .filter((l) => l.selection || l.odds > 0);
}

// What a stored bet must satisfy. Returns an error message, or '' when fine.
// A blank/zero odds figure is tolerated (imports and voids can lack one), but a
// stake or price that can only be a mistake would corrupt every total.
function validateBet(b) {
  if (!(b.stake >= 0) || b.stake > 10_000_000) return 'Enter a stake between 0 and 10,000,000.';
  if (b.odds < 0 || (b.odds > 0 && b.odds < 1) || b.odds > 100_000) return 'Odds must be 1.00 or higher.';
  if (b.payout != null && (!(b.payout >= 0) || b.payout > 1_000_000_000)) return 'That return amount is not valid.';
  return '';
}

function sanitise(body) {
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const status = STATUSES.includes(body.status) ? body.status : 'pending';

  // Multi-selection bets carry their picks in `legs`.
  //  · Double / Treble / Accumulator (2, 3, or 4+ selections from different games) — combined odds are the
  //    product of each leg's odds.
  //  · Bet builder: selections within the SAME game, priced by the bookmaker as
  //    one combined price, so we keep the odds the user entered.
  const legs = cleanLegs(body.legs).slice(0, 30);
  const requestedType = (body.bet_type || '').trim();
  const isBuilder = requestedType === 'Bet builder' && legs.length >= 2;
  const isAcca = !isBuilder && legs.length >= 2;
  let odds = num(body.odds);
  let selection = String(body.selection || '').trim().slice(0, 300);
  let bet_type = requestedType;
  if (isAcca) {
    // Multiply the legs' prices only when every leg has one. A double or treble whose slip shows just
    // the combined price keeps that price (multiplying unpriced legs would turn it into 1.00).
    if (legs.every((l) => l.odds > 1) || !(odds > 1)) odds = Number(legs.reduce((p, l) => p * (l.odds || 1), 1).toFixed(3));
    if (!selection) selection = legs.map((l) => l.selection).filter(Boolean).join(' / ');
    bet_type = multiTypeFor(legs.length);
  } else if (isBuilder) {
    // Odds stay as the single combined price the user entered.
    if (!selection) selection = legs.map((l) => l.selection).filter(Boolean).join(' / ');
    bet_type = 'Bet builder';
  }

  // Each-way: total outlay (Win + Place) is stored in `stake`. The client
  // computes the each-way return and sends it as `payout`, so we don't try to
  // second-guess it here — we only auto-fill the simple win = stake × odds case.
  const eachWay = !!body.each_way;
  const ewFraction = eachWay ? (String(body.ew_fraction || '').trim() || '1/5') : null;
  const ewPlaces = eachWay && body.ew_places !== '' && body.ew_places != null ? Math.max(0, Math.round(num(body.ew_places))) : null;
  // Winnings boost fraction (e.g. 0.25). Clamp to a sane 0–5 (0–500%).
  const boost = Math.min(5, Math.max(0, num(body.boost)));

  let payout = body.payout === '' || body.payout == null ? null : num(body.payout);
  // Auto-fill payout for a plain (non-each-way) won bet if not supplied, adding
  // any winnings boost to the profit part (stake back unchanged).
  if (!eachWay && status === 'won' && (payout == null || payout === 0)) {
    const stakeN = num(body.stake);
    payout = Number((stakeN + (stakeN * odds - stakeN) * (1 + boost)).toFixed(2));
  }
  if (status === 'lost') payout = 0;
  return {
    // Dates must look like YYYY-MM-DD (the app sorts and groups on them).
    placed_at: /^\d{4}-\d{2}-\d{2}/.test(String(body.placed_at || '')) ? String(body.placed_at).slice(0, 10) : new Date().toISOString().slice(0, 10),
    sport: String(body.sport || '').trim().slice(0, 60),
    event: String(body.event || '').trim().slice(0, 300),
    selection,
    bet_type,
    bookmaker: String(body.bookmaker || '').trim().slice(0, 60),
    tipster: String(body.tipster || '').trim().slice(0, 60),
    stake: num(body.stake),
    odds,
    status,
    payout,
    notes: '', // notes were removed as a feature — never stored anymore
    tags: JSON.stringify(Array.isArray(body.tags) ? body.tags.slice(0, 20).map((t) => String(t).slice(0, 40)) : []),
    legs: JSON.stringify(legs),
    each_way: eachWay ? 1 : 0,
    ew_fraction: ewFraction,
    ew_places: ewPlaces,
    boost,
  };
}

// List all bets for the current user's active tracker.
router.get('/', (req, res) => {
  const trackerId = resolveTrackerId(req.userId, req.query.tracker);
  const rows = db
    .prepare('SELECT * FROM bets WHERE user_id = ? AND tracker_id = ? ORDER BY placed_at DESC, created_at DESC')
    .all(req.userId, trackerId);
  res.json({ bets: rows.map(rowToBet), tracker: trackerId });
});

// Aggregate stats for the dashboard (scoped to the active tracker).
router.get('/stats', (req, res) => {
  const trackerId = resolveTrackerId(req.userId, req.query.tracker);
  const rows = db
    .prepare('SELECT * FROM bets WHERE user_id = ? AND tracker_id = ?')
    .all(req.userId, trackerId)
    .map(rowToBet);
  res.json({ stats: computeStats(withUnits(rows, loadStaking(req.userId))) });
});

// A blurred-out taste of the breakdowns for free accounts (labels and direction only, no amounts).
router.get('/analytics/preview', (req, res) => {
  if (isPro(req.userId)) return res.json({ available: false, groups: [] });
  const trackerId = resolveTrackerId(req.userId, req.query.tracker);
  const rows = db
    .prepare('SELECT * FROM bets WHERE user_id = ? AND tracker_id = ?')
    .all(req.userId, trackerId)
    .map(rowToBet);
  const withU = withUnits(rows, loadStaking(req.userId));
  const settled = withU.filter((b) => ['won', 'lost', 'void', 'cashout', 'placed'].includes(b.status)).length;
  res.json(analyticsPreview(computeAnalytics(withU), settled));
});

// Deeper analytics (the Performance page) is a Pro feature — the dashboard's
// headline numbers (net profit, ROI, win rate, chart) stay free via /stats.
// Free accounts get a locked response so the client can show the upgrade wall.
router.get('/analytics', (req, res) => {
  const pro = isPro(req.userId);
  if (!pro) return res.json({ pro: false, locked: true });

  const trackerId = resolveTrackerId(req.userId, req.query.tracker);
  const all = db
    .prepare('SELECT * FROM bets WHERE user_id = ? AND tracker_id = ?')
    .all(req.userId, trackerId)
    .map(rowToBet);

  const applied = {};
  let rows = all;
  if (pro) {
    const { from, to, sport, tipster } = req.query;
    if (from) { rows = rows.filter((b) => (b.placed_at || '') >= from); applied.from = String(from); }
    if (to) { rows = rows.filter((b) => (b.placed_at || '') <= to); applied.to = String(to); }
    if (sport) { rows = rows.filter((b) => (b.sport || '') === sport); applied.sport = String(sport); }
    if (tipster) { rows = rows.filter((b) => (b.tipster || '') === tipster); applied.tipster = String(tipster); }
  }

  const distinct = (key) => [...new Set(all.map((b) => b[key]).filter(Boolean))].sort();
  res.json({
    analytics: computeAnalytics(withUnits(rows, loadStaking(req.userId))),
    pro,
    filters: applied,
    options: { sports: distinct('sport'), tipsters: distinct('tipster'), bookmakers: distinct('bookmaker') },
  });
});

// Validate and save one bet for a user. Shared by the API and the Telegram bot so a
// bet is checked and stored the same way wherever it comes from. Returns { bet } or { error }.
export const NO_TRACKER = 'You have no tracker yet. Create one first (menu → New tracker), then add your bets.';
export function insertBet(userId, raw, requestedTracker) {
  const b = sanitise(raw || {});
  const problem = validateBet(b);
  if (problem) return { error: problem };
  const id = nanoid();
  const now = new Date().toISOString();
  const trackerId = resolveTrackerId(userId, requestedTracker);
  // After deleting your last tracker only a hidden stand-in is left: no bets until you create a real one.
  if (getTracker(userId, trackerId)?.placeholder) return { error: NO_TRACKER, noTracker: true };
  db.prepare(
    `INSERT INTO bets (id, user_id, tracker_id, placed_at, sport, event, selection, bet_type,
       bookmaker, tipster, stake, odds, status, payout, notes, tags, legs, each_way, ew_fraction, ew_places, boost, created_at, updated_at)
     VALUES (@id, @user_id, @tracker_id, @placed_at, @sport, @event, @selection, @bet_type,
       @bookmaker, @tipster, @stake, @odds, @status, @payout, @notes, @tags, @legs, @each_way, @ew_fraction, @ew_places, @boost, @created_at, @updated_at)`
  ).run({ id, user_id: userId, tracker_id: trackerId, ...b, created_at: now, updated_at: now });
  return { bet: rowToBet(db.prepare('SELECT * FROM bets WHERE id = ?').get(id)) };
}

// Tracking a bet needs an account: guests can look around and answer the questions, but not save bets.
const needAccount = (req, res, next) =>
  isGuestUser(req.userId) ? res.status(403).json({ error: 'Create a free account to track bets.', needAccount: true }) : next();

router.post('/', needAccount, (req, res) => {
  const r = insertBet(req.userId, req.body || {}, (req.body || {}).tracker_id || req.query.tracker);
  if (r.noTracker) return res.status(409).json({ error: r.error, noTracker: true });
  if (r.error) return res.status(400).json({ error: r.error });
  res.status(201).json({ bet: r.bet });
});

// Bulk-import bets (CSV upload, parsed client-side) into the active tracker.
// Pro-only: bringing an existing history across is a premium convenience.
const IMPORT_MAX = 5000;
router.post('/import', needAccount, requirePro, (req, res) => {
  const list = Array.isArray((req.body || {}).bets) ? req.body.bets : null;
  if (!list) return res.status(400).json({ error: 'Expected a "bets" array.' });
  if (list.length === 0) return res.status(400).json({ error: 'No rows to import.' });
  if (list.length > IMPORT_MAX) {
    return res.status(400).json({ error: `Too many rows — import up to ${IMPORT_MAX} at a time.` });
  }
  const trackerId = resolveTrackerId(req.userId, (req.body || {}).tracker_id || req.query.tracker);
  if (getTracker(req.userId, trackerId)?.placeholder) return res.status(409).json({ error: NO_TRACKER, noTracker: true });
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT INTO bets (id, user_id, tracker_id, placed_at, sport, event, selection, bet_type,
       bookmaker, tipster, stake, odds, status, payout, notes, tags, legs, each_way, ew_fraction, ew_places, boost, created_at, updated_at)
     VALUES (@id, @user_id, @tracker_id, @placed_at, @sport, @event, @selection, @bet_type,
       @bookmaker, @tipster, @stake, @odds, @status, @payout, @notes, @tags, @legs, @each_way, @ew_fraction, @ew_places, @boost, @created_at, @updated_at)`
  );
  let imported = 0;
  let skipped = 0; // rows with an impossible stake or price are left out, not the whole file
  const insertAll = db.transaction((rows) => {
    for (const raw of rows) {
      const b = sanitise(raw || {});
      if (validateBet(b)) { skipped++; continue; }
      imported++;
      stmt.run({ id: nanoid(), user_id: req.userId, tracker_id: trackerId, ...b, created_at: now, updated_at: now });
    }
  });
  insertAll(list);
  res.status(201).json({ imported, skipped, tracker: trackerId });
});

router.put('/:id', (req, res) => {
  const existing = db
    .prepare('SELECT * FROM bets WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.userId);
  if (!existing) return res.status(404).json({ error: 'Bet not found' });
  const merged = { ...rowToBet(existing), ...req.body };
  // Changing the stake, odds, boost or legs of a settled win without sending a
  // new return would leave the old payout behind and quietly skew every total,
  // so drop it and let it be recomputed from the new figures.
  const body = req.body || {};
  if (merged.status === 'won' && !merged.each_way && !('payout' in body) && ['stake', 'odds', 'boost', 'legs'].some((k) => k in body)) merged.payout = null;
  const b = sanitise(merged);
  const problem = validateBet(b);
  if (problem) return res.status(400).json({ error: problem });
  db.prepare(
    `UPDATE bets SET placed_at=@placed_at, sport=@sport, event=@event,
       selection=@selection, bet_type=@bet_type, bookmaker=@bookmaker,
       tipster=@tipster, stake=@stake, odds=@odds, status=@status, payout=@payout,
       notes=@notes, tags=@tags, legs=@legs, each_way=@each_way, ew_fraction=@ew_fraction,
       ew_places=@ew_places, boost=@boost, updated_at=@updated_at WHERE id=@id AND user_id=@user_id`
  ).run({
    ...b,
    id: req.params.id,
    user_id: req.userId,
    updated_at: new Date().toISOString(),
  });
  const row = db.prepare('SELECT * FROM bets WHERE id = ?').get(req.params.id);
  res.json({ bet: rowToBet(row) });
});

router.delete('/:id', (req, res) => {
  const info = db
    .prepare('DELETE FROM bets WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.userId);
  if (info.changes === 0) return res.status(404).json({ error: 'Bet not found' });
  res.json({ ok: true });
});

export default router;
