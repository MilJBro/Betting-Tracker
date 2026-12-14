// Free bets and boosts you've been given: add them, see what's about to run out, mark them used.
import { Router } from 'express';
import { nanoid } from 'nanoid';
import { db } from '../lib/db.js';
import { requireAuth } from '../lib/auth.js';
import { shapeOffer, summarise } from '../lib/offers.js';

const router = Router();
router.use(requireAuth);
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const MAX_PER_USER = 300;
const KINDS = ['free_bet', 'boost', 'other'];

const text = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

/** Turns a request body into clean column values, or { error }. `existing` fills in what a partial update leaves out. */
function clean(body, existing = {}) {
  const b = body || {};
  const kind = b.kind !== undefined ? b.kind : existing.kind;
  if (!KINDS.includes(kind)) return { error: 'Choose free bet, boost or other.' };
  const bookmaker = b.bookmaker !== undefined ? text(b.bookmaker, 60) : existing.bookmaker || '';
  const note = b.note !== undefined ? text(b.note, 200) : existing.note || '';
  let amount = null, boostPct = null;
  if (kind === 'free_bet') {
    amount = b.amount !== undefined ? Number(b.amount) : existing.amount;
    if (!(amount > 0) || amount > 100000) return { error: 'Enter how much the free bet is worth.' };
    amount = Math.round(amount * 100) / 100;
  } else if (kind === 'boost') {
    boostPct = b.boostPct !== undefined ? Number(b.boostPct) : existing.boost_pct;
    if (!(boostPct > 0) || boostPct > 1000) return { error: 'Enter the boost as a percentage, like 25.' };
    boostPct = Math.round(boostPct * 100) / 100;
  } else if (!note && !bookmaker) {
    return { error: 'Add the bookmaker or a short note about the offer.' };
  }
  let expiresOn = b.expiresOn !== undefined ? (b.expiresOn || null) : existing.expires_on || null;
  if (expiresOn && !validDate(expiresOn)) return { error: 'That expiry date isn’t valid.' };
  return { kind, bookmaker, note, amount, boostPct, expiresOn };
}

router.get('/', (req, res) => {
  const rows = db.prepare('SELECT * FROM offers WHERE user_id = ? ORDER BY created_at DESC').all(req.userId);
  const offers = rows.map((r) => shapeOffer(r));
  res.json({ offers, summary: summarise(offers) });
});

router.post('/', (req, res) => {
  const c = clean(req.body);
  if (c.error) return res.status(400).json({ error: c.error });
  const n = db.prepare('SELECT COUNT(*) AS n FROM offers WHERE user_id = ?').get(req.userId).n;
  if (n >= MAX_PER_USER) return res.status(400).json({ error: 'You have a lot of offers saved. Delete some old ones first.' });
  const now = new Date().toISOString();
  const id = nanoid();
  db.prepare(
    `INSERT INTO offers (id, user_id, kind, bookmaker, amount, boost_pct, note, expires_on, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
  ).run(id, req.userId, c.kind, c.bookmaker, c.amount, c.boostPct, c.note, c.expiresOn, now, now);
  res.status(201).json({ offer: shapeOffer(db.prepare('SELECT * FROM offers WHERE id = ?').get(id)) });
});

router.put('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM offers WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!row) return res.status(404).json({ error: 'Offer not found.' });
  const b = req.body || {};
  let status = row.status, usedAt = row.used_at;
  if (b.status !== undefined) {
    if (!['active', 'used'].includes(b.status)) return res.status(400).json({ error: 'Status must be active or used.' });
    status = b.status;
    usedAt = status === 'used' ? new Date().toISOString() : null;
  }
  const hasFields = ['kind', 'bookmaker', 'amount', 'boostPct', 'note', 'expiresOn'].some((k) => b[k] !== undefined);
  let c = { kind: row.kind, bookmaker: row.bookmaker, note: row.note, amount: row.amount, boostPct: row.boost_pct, expiresOn: row.expires_on };
  if (hasFields) {
    c = clean(b, row);
    if (c.error) return res.status(400).json({ error: c.error });
  }
  // A changed expiry date means it should be flagged again before the new date.
  const reminded = c.expiresOn !== row.expires_on ? null : row.reminded_at;
  db.prepare(
    `UPDATE offers SET kind = ?, bookmaker = ?, amount = ?, boost_pct = ?, note = ?, expires_on = ?, status = ?, used_at = ?, reminded_at = ?, updated_at = ? WHERE id = ?`
  ).run(c.kind, c.bookmaker, c.amount, c.boostPct, c.note, c.expiresOn, status, usedAt, reminded, new Date().toISOString(), row.id);
  res.json({ offer: shapeOffer(db.prepare('SELECT * FROM offers WHERE id = ?').get(row.id)) });
});

router.delete('/:id', (req, res) => {
  const r = db.prepare('DELETE FROM offers WHERE id = ? AND user_id = ?').run(req.params.id, req.userId);
  if (!r.changes) return res.status(404).json({ error: 'Offer not found.' });
  res.json({ ok: true });
});

export default router;
