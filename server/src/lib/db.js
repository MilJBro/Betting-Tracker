import Database from 'better-sqlite3';
import { join } from 'node:path';
import { config } from './config.js';

const dbPath = process.env.DB_PATH || join(config.dataDir, 'betting-tracker.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// --- Schema -----------------------------------------------------------------
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT UNIQUE NOT NULL,
  username      TEXT NOT NULL,
  password      TEXT NOT NULL,
  token_version INTEGER NOT NULL DEFAULT 0,
  reset_token   TEXT,
  reset_expires TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  user_id      TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bets (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  placed_at    TEXT NOT NULL,
  sport        TEXT,
  event        TEXT,
  selection    TEXT,
  bet_type     TEXT,
  bookmaker    TEXT,
  tipster      TEXT,
  stake        REAL NOT NULL DEFAULT 0,
  odds         REAL NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'pending',
  payout       REAL,
  notes        TEXT,
  tags         TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bets_user ON bets(user_id, placed_at);

CREATE TABLE IF NOT EXISTS shares (
  public_id    TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enabled      INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_shares_user ON shares(user_id);

-- A user can keep several separate trackers (e.g. one per tipster). Each owns
-- its own bets and its own bankroll.
CREATE TABLE IF NOT EXISTS trackers (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  bankroll_start REAL NOT NULL DEFAULT 0,
  position       INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trackers_user ON trackers(user_id);

-- Lightweight, first-party usage analytics for the private admin Insights page.
-- No personal data: just a random per-browser session id, the (optional) signed
-- in user, the path, and a timestamp. 'view' = a page view, 'ping' = a heartbeat
-- while the tab is open (used for live-visitor and time-on-app figures).
CREATE TABLE IF NOT EXISTS analytics_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          INTEGER NOT NULL,
  session_id  TEXT NOT NULL,
  user_id     TEXT,
  path        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'view'
);
CREATE INDEX IF NOT EXISTS idx_analytics_ts ON analytics_events(ts);
CREATE INDEX IF NOT EXISTS idx_analytics_session ON analytics_events(session_id, ts);
`);

// --- Lightweight migrations -------------------------------------------------
// Add columns that may be missing on databases created by earlier versions.
function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
ensureColumn('users', 'token_version', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'reset_token', 'TEXT');
ensureColumn('users', 'reset_expires', 'TEXT');
ensureColumn('bets', 'tipster', 'TEXT');
// Monetisation: subscription plan + monthly bet-slip scan usage.
ensureColumn('users', 'plan', "TEXT NOT NULL DEFAULT 'free'");
ensureColumn('users', 'scan_month', 'TEXT'); // 'YYYY-MM' of the current window
ensureColumn('users', 'scan_count', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'tg_month', 'TEXT'); // Telegram tip reads: own monthly allowance for free accounts
ensureColumn('users', 'tg_count', 'INTEGER NOT NULL DEFAULT 0');
// Stripe billing: the customer this user maps to (for the Pro subscription).
ensureColumn('users', 'stripe_customer_id', 'TEXT');
// Subscription snapshot from Stripe, so the Plan card can say "trial ends…" /
// "Pro until…" / "renews…". sub_ends_at is unix seconds.
ensureColumn('users', 'sub_status', 'TEXT');
ensureColumn('users', 'sub_ends_at', 'INTEGER');
ensureColumn('users', 'sub_cancelling', 'INTEGER NOT NULL DEFAULT 0');
// The free trial is once per account: set the first time Stripe reports a subscription.
ensureColumn('users', 'trial_used', 'INTEGER NOT NULL DEFAULT 0');
// 1 once the person has unsubscribed from tips/reminder emails (never sent to them again).
ensureColumn('users', 'email_optout', 'INTEGER NOT NULL DEFAULT 0');
db.exec(`CREATE TABLE IF NOT EXISTS email_sends (
  campaign TEXT NOT NULL, user_id TEXT NOT NULL, sent_at INTEGER NOT NULL,
  PRIMARY KEY (campaign, user_id)
)`);
db.prepare('UPDATE users SET trial_used = 1 WHERE trial_used = 0 AND sub_status IS NOT NULL').run();
// Multiple trackers: each bet belongs to a tracker; a share targets one.
ensureColumn('bets', 'tracker_id', 'TEXT');
ensureColumn('shares', 'tracker_id', 'TEXT');
// Accumulators: the individual legs (JSON array of {selection, odds}).
ensureColumn('bets', 'legs', 'TEXT');
// Each-way bets (racing, golf…): a Win part + a Place part. `stake` holds the
// total outlay (both parts); ew_fraction is the place-terms fraction ("1/5").
ensureColumn('bets', 'each_way', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('bets', 'ew_fraction', 'TEXT');
ensureColumn('bets', 'ew_places', 'INTEGER');
// Winnings boost applied to the return (e.g. 0.25 for a bookmaker's +25% offer).
ensureColumn('bets', 'boost', 'REAL NOT NULL DEFAULT 0');
// Analytics: visitor country (2-letter ISO code from Cloudflare's cf-ipcountry).
ensureColumn('analytics_events', 'country', 'TEXT');
// Where the visitor / signup came from (e.g. 'X / Twitter'); NULL = direct or unknown.
ensureColumn('analytics_events', 'source', 'TEXT');
ensureColumn('users', 'signup_source', 'TEXT');
// Guest accounts: someone who tapped "Get started" and is trying the app before creating an account. They get a
// real (empty) account with a made-up address; creating an account later fills in the real details on the same row,
// so nothing they entered is lost. `guest_at` stays set after they join, so Insights can show how many did.
ensureColumn('users', 'preview_free', 'INTEGER NOT NULL DEFAULT 0'); // an owner trying the app as a free user (see plan.js)
ensureColumn('users', 'is_guest', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'guest_at', 'TEXT');
// Real accounts only. Anything that counts, lists or emails people uses this, so guests never inflate it.
db.exec('CREATE VIEW IF NOT EXISTS members AS SELECT * FROM users WHERE is_guest = 0');

// Notes were removed as a feature — wipe any stored notes so they're gone from
// every tracked bet. Idempotent: a no-op once there are none left to clear.
db.prepare("UPDATE bets SET notes = NULL WHERE notes IS NOT NULL AND notes <> ''").run();

// Analytics retention: keep ~90 days so the table can't grow without bound.
db.prepare('DELETE FROM analytics_events WHERE ts < ?').run(Date.now() - 90 * 24 * 60 * 60 * 1000);

// --- One-off data migration: give every user a default tracker and adopt any
// bets that predate trackers. Idempotent — safe to run on every boot.
const usersNeedingTracker = db
  .prepare(
    `SELECT u.id AS uid, s.data AS settings
       FROM users u
       LEFT JOIN settings s ON s.user_id = u.id
      WHERE NOT EXISTS (SELECT 1 FROM trackers t WHERE t.user_id = u.id)`
  )
  .all();
const makeId = () => 't' + Math.random().toString(36).slice(2, 12);
const nowIso = () => new Date().toISOString();
for (const row of usersNeedingTracker) {
  let bankroll = 0;
  try { bankroll = Number(JSON.parse(row.settings || '{}')?.bankroll?.starting) || 0; } catch {}
  const tid = makeId();
  db.prepare(
    'INSERT INTO trackers (id, user_id, name, bankroll_start, position, created_at) VALUES (?, ?, ?, ?, 0, ?)'
  ).run(tid, row.uid, 'My bets', bankroll, nowIso());
  db.prepare('UPDATE bets SET tracker_id = ? WHERE user_id = ? AND (tracker_id IS NULL OR tracker_id = ?)').run(tid, row.uid, '');
}
// Adopt any still-orphaned bets (e.g. tracker existed but column was null).
const orphans = db.prepare('SELECT DISTINCT user_id FROM bets WHERE tracker_id IS NULL OR tracker_id = ?').all('');
for (const o of orphans) {
  const t = db.prepare('SELECT id FROM trackers WHERE user_id = ? ORDER BY position, created_at LIMIT 1').get(o.user_id);
  if (t) db.prepare('UPDATE bets SET tracker_id = ? WHERE user_id = ? AND (tracker_id IS NULL OR tracker_id = ?)').run(t.id, o.user_id, '');
}

export default db;

// ---- Community: following + the public directory ------------------------------
// Appearing in the directory is a separate opt-in on top of having a share page,
// and the owner can hide an account from it (blocked).
ensureColumn('shares', 'listed', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('shares', 'blocked', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'feed_seen_at', 'TEXT');
db.exec(`
CREATE TABLE IF NOT EXISTS follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followed_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (follower_id, followed_id)
);
CREATE INDEX IF NOT EXISTS idx_follows_followed ON follows(followed_id);
`);

// ---- Telegram bot --------------------------------------------------------------
// A user links one Telegram chat. Tips they send the bot become "asking" rows until
// they answer Yes (tracked) or No (declined); unanswered ones expire to "missed".
// Only the parsed bet is kept, never the original text or image.
db.exec(`
CREATE TABLE IF NOT EXISTS telegram_links (
  user_id   TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  chat_id   TEXT NOT NULL UNIQUE,
  name      TEXT,
  linked_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS telegram_link_tokens (
  token      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS telegram_tips (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_id           TEXT NOT NULL,
  prompt_message_id INTEGER,
  bet               TEXT NOT NULL,
  status            TEXT NOT NULL,
  awaiting          TEXT,
  created_at        INTEGER NOT NULL,
  answered_at       INTEGER,
  bet_id            TEXT
);
CREATE INDEX IF NOT EXISTS idx_tg_tips_user ON telegram_tips(user_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_tg_tips_status ON telegram_tips(status, created_at);
`);
ensureColumn('trackers', 'placeholder', 'INTEGER NOT NULL DEFAULT 0'); // an empty stand-in kept after you delete your last tracker; hidden until you use it
ensureColumn('telegram_tips', 'source', 'TEXT'); // group message a /track reply came from (stops double-tracking)
ensureColumn('telegram_links', 'reminders', 'INTEGER NOT NULL DEFAULT 1');
// Settle reminders became opt-in: switch everyone's off once. After this, only people who turn them on get them.
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'app_kv'").get()) {
  db.exec('CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
}
if (!db.prepare("SELECT 1 FROM app_kv WHERE key = 'tg_reminders_opt_in'").get()) {
  db.prepare('UPDATE telegram_links SET reminders = 0').run();
  db.prepare("INSERT INTO app_kv (key, value) VALUES ('tg_reminders_opt_in', '1')").run();
}
db.exec(`
CREATE TABLE IF NOT EXISTS telegram_reminders (
  bet_id   TEXT PRIMARY KEY REFERENCES bets(id) ON DELETE CASCADE,
  count    INTEGER NOT NULL DEFAULT 0,
  last_at  INTEGER NOT NULL DEFAULT 0
);
`);
ensureColumn('telegram_tips', 'ask_message_id', 'INTEGER'); // the "what odds / stake?" question, so a reply can be matched to its bet
ensureColumn('telegram_tips', 'asked_at', 'INTEGER');
ensureColumn('telegram_links', 'auto_add', 'INTEGER NOT NULL DEFAULT 1'); // add tips straight away (1) or ask Track this bet? first (0)

// Offers: free bets and boosts a person has been given, so none expire unused.
db.exec(`
CREATE TABLE IF NOT EXISTS offers (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,            -- 'free_bet' | 'boost' | 'other'
  bookmaker   TEXT,
  amount      REAL,                     -- free bet value
  boost_pct   REAL,                     -- winnings boost, e.g. 25 means +25%
  note        TEXT,
  expires_on  TEXT,                     -- YYYY-MM-DD (UK date), or null for no expiry
  status      TEXT NOT NULL DEFAULT 'active', -- 'active' | 'used'
  used_at     TEXT,
  reminded_at TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_offers_user ON offers(user_id, status);
`);

// Push notifications: one row per device that turned them on, a one-row-per-user
// record of the last reminder, and a tiny key/value table for the VAPID keys.
db.exec(`
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  reminders  INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);
CREATE TABLE IF NOT EXISTS push_state (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS app_kv (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// Every paid AI read (bet-slip scans, Telegram tips, the owner's checks), so the owner can see usage and
// estimate cost on the Insights page. The balance itself lives in the Anthropic Console.
db.exec(`
CREATE TABLE IF NOT EXISTS ai_reads (
  at         INTEGER NOT NULL,
  source     TEXT NOT NULL,
  images     INTEGER NOT NULL DEFAULT 0,
  tokens_in  INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ai_reads_at ON ai_reads(at);
`);

// Doubles and trebles used to be stored as "Accumulator". Relabel them once by how many selections they have.
if (!db.prepare("SELECT 1 FROM app_kv WHERE key = 'bet_types_v2'").get()) {
  db.prepare(
    `UPDATE bets SET bet_type = CASE json_array_length(legs) WHEN 2 THEN 'Double' ELSE 'Treble' END
      WHERE bet_type = 'Accumulator' AND legs IS NOT NULL AND json_valid(legs) AND json_array_length(legs) IN (2, 3)`
  ).run();
  db.prepare("INSERT INTO app_kv (key, value) VALUES ('bet_types_v2', '1')").run();
}
