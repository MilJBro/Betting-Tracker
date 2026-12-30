import { Router } from 'express';
import { db } from '../lib/db.js';
import { requireAuth } from '../lib/auth.js';
import { requireAdmin, isAdminEmail } from '../lib/admin.js';
import { runTipSelfTest, TIP_CASES } from '../lib/tipFixtures.js';
import { generateCases, TIP_CATEGORIES, MAX_GENERATED } from '../lib/tipGenerator.js';
import { config } from '../lib/config.js';
import { cancelAllSubscriptions } from '../lib/stripe.js';
import { emailEnabled, sendMail } from '../lib/mailer.js';
import { campaignEmail, recipients, optedOutCount, runCampaign, jobStatus } from '../lib/campaign.js';

const router = Router();
router.use(requireAuth, requireAdmin);

const DAY = 24 * 60 * 60 * 1000;
const one = (sql, ...p) => db.prepare(sql).get(...p);
const all = (sql, ...p) => db.prepare(sql).all(...p);

// "Today" starts at midnight in the VIEWER's time zone. The server runs in UTC,
// so the browser sends its offset (minutes behind UTC, as Date#getTimezoneOffset
// reports it) and we measure the day from there.
function tzOf(req) {
  const n = parseInt(req.query.tz, 10);
  return Number.isFinite(n) && Math.abs(n) <= 14 * 60 ? n : new Date().getTimezoneOffset();
}
export function startOfDayMs(tz, now = Date.now()) {
  return Math.floor((now - tz * 60000) / DAY) * DAY + tz * 60000;
}

// The time window a request asks for: `days=today` (midnight to now) or a
// trailing number of days. Today's charts bucket by hour instead of by day.
function windowOf(req) {
  const tz = tzOf(req);
  const now = Date.now();
  const todayMs = startOfDayMs(tz, now);
  if (String(req.query.days) === 'today') {
    return { today: true, days: 1, label: 'today', since: todayMs, sinceIso: new Date(todayMs).toISOString(), tz, todayMs, now };
  }
  const days = Math.min(90, Math.max(1, parseInt(req.query.days, 10) || 30));
  const since = now - days * DAY;
  return { today: false, days, label: `${days} days`, since, sinceIso: new Date(since).toISOString(), tz, todayMs, now };
}
// SQL for the chart bucket of an analytics timestamp column (ms): hour of the
// viewer's day when looking at today, otherwise the server's calendar day.
const tsBucket = (win, col = 'ts') => win.today
  ? `strftime('%H', ${col} / 1000 - ${win.tz * 60}, 'unixepoch')`
  : `date(${col} / 1000, 'unixepoch', 'localtime')`;
// Same for an ISO created_at column.
const isoBucket = (win, col = 'created_at') => win.today
  ? `strftime('%H', ${col}, '${-win.tz >= 0 ? '+' : '-'}${Math.abs(win.tz)} minutes')`
  : `substr(${col}, 1, 10)`;
// Fill quiet hours (so far today) or days with zero so charts have no gaps.
function fillWindow(win, rows) {
  if (!win.today) return fillDays(rows, win.days);
  const map = new Map(rows.map((r) => [r.d, r.v]));
  const hoursSoFar = new Date(win.now - win.tz * 60000).getUTCHours();
  return Array.from({ length: hoursSoFar + 1 }, (_, h) => {
    const d = String(h).padStart(2, '0');
    return { d, v: map.get(d) || 0 };
  });
}


// The sign-up journey for people who first appeared in the window (owner accounts left out): started -> made an
// account -> first bet -> 5+ bets, plus a few side figures, a per-source version, and the sign-up screens people
// reached. Every step counts only people who also passed the one before it, so the drop-offs add up.
function funnelStats(win, sources) {
  const owners = (config.adminEmails || []).map((e) => String(e).toLowerCase());
  const marks = (owners.length ? owners : ['']).map(() => '?').join(',');
  const ownerArgs = owners.length ? owners : [''];
  const row = (extraWhere = '', ...args) => one(
    `SELECT COUNT(*) started,
            COALESCE(SUM(u.is_guest = 0), 0) accounts,
            COALESCE(SUM(u.is_guest = 0 AND hasbet), 0) firstBet,
            COALESCE(SUM(u.is_guest = 0 AND bets >= 5), 0) fiveBets,
            COALESCE(SUM(onboarded), 0) questions,
            COALESCE(SUM(u.is_guest = 0 AND u.created_at < ? AND back), 0) cameBack,
            COALESCE(SUM(u.is_guest = 0 AND u.created_at < ?), 0) cameBackOf,
            COALESCE(SUM(u.is_guest = 0 AND tg), 0) telegram,
            COALESCE(SUM(u.is_guest = 0 AND u.plan = 'pro'), 0) pro
       FROM (
         SELECT u.*,
                (SELECT COUNT(*) FROM bets b WHERE b.user_id = u.id) bets,
                EXISTS(SELECT 1 FROM bets b WHERE b.user_id = u.id) hasbet,
                COALESCE((SELECT json_extract(s.data, '$.profile.onboarded') FROM settings s WHERE s.user_id = u.id), 0) = 1 onboarded,
                EXISTS(SELECT 1 FROM analytics_events e WHERE e.user_id = u.id
                        AND e.ts > CAST(strftime('%s', u.created_at) AS INTEGER) * 1000 + ${DAY}) back,
                EXISTS(SELECT 1 FROM telegram_links t WHERE t.user_id = u.id) tg
           FROM users u
          WHERE u.created_at >= ? AND lower(u.email) NOT IN (${marks}) ${extraWhere}
       ) u`,
    new Date(Date.now() - DAY).toISOString(), new Date(Date.now() - DAY).toISOString(), win.sinceIso, ...ownerArgs, ...args);
  const all_ = row();

  // The same figures for each place people came from (the tag on the link, or the referring site).
  const bySource = {};
  for (const r of sources) {
    if (!r.visitors && !r.signups) continue;
    const src = r.source;
    const f = src === DIRECT
      ? row(' AND u.signup_source IS NULL')
      : row(' AND u.signup_source = ?', src);
    bySource[src] = { visitors: r.visitors, started: f.started, accounts: f.accounts, firstBet: f.firstBet };
  }

  const steps = all(
    "SELECT path, COUNT(DISTINCT session_id) n FROM analytics_events WHERE kind = 'step' AND ts >= ? GROUP BY path",
    win.since
  );
  return {
    landingVisitors: one("SELECT COUNT(DISTINCT session_id) n FROM analytics_events WHERE kind = 'view' AND path = '/' AND user_id IS NULL AND ts >= ?", win.since).n,
    started: all_.started, accounts: all_.accounts, firstBet: all_.firstBet, fiveBets: all_.fiveBets,
    questions: all_.questions, cameBack: all_.cameBack, cameBackOf: all_.cameBackOf, telegram: all_.telegram, pro: all_.pro,
    bySource: Object.entries(bySource).map(([source, v]) => ({ source, ...v })).sort((a, b) => b.visitors - a.visitors).slice(0, 6),
    steps,
  };
}

// Everything the private Insights page needs, in one call it can poll for a
// live feel. `days` selects the trailing window for the range figures.
router.get('/stats', (req, res) => {
  const win = windowOf(req);
  const { days, now, since, sinceIso, todayMs } = win;
  const liveSince = now - 3 * 60 * 1000; // "online now" = active in last 3 min
  const todayIso = new Date(todayMs).toISOString();

  const liveNow = one('SELECT COUNT(DISTINCT session_id) n FROM analytics_events WHERE ts >= ?', liveSince).n;

  // What those live visitors are currently looking at (their latest page).
  const liveRows = all(
    `SELECT session_id, path, MAX(ts) mt FROM analytics_events
       WHERE ts >= ? AND kind = 'view' GROUP BY session_id`,
    liveSince
  );
  const liveByPageMap = {};
  for (const r of liveRows) liveByPageMap[r.path] = (liveByPageMap[r.path] || 0) + 1;
  const livePages = Object.entries(liveByPageMap)
    .map(([path, n]) => ({ path, n }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 6);

  const today = {
    visitors: one('SELECT COUNT(DISTINCT session_id) n FROM analytics_events WHERE ts >= ?', todayMs).n,
    views: one("SELECT COUNT(*) n FROM analytics_events WHERE kind = 'view' AND ts >= ?", todayMs).n,
    signups: one('SELECT COUNT(*) n FROM members WHERE created_at >= ?', todayIso).n,
  };

  const range = {
    visitors: one('SELECT COUNT(DISTINCT session_id) n FROM analytics_events WHERE ts >= ?', since).n,
    views: one("SELECT COUNT(*) n FROM analytics_events WHERE kind = 'view' AND ts >= ?", since).n,
    signups: one('SELECT COUNT(*) n FROM members WHERE created_at >= ?', sinceIso).n,
    // People who tapped Get started (guests), and how many of them have since created an account.
    guestsStarted: one('SELECT COUNT(*) n FROM users WHERE guest_at >= ?', sinceIso).n,
    guestsJoined: one('SELECT COUNT(*) n FROM users WHERE guest_at >= ? AND is_guest = 0', sinceIso).n,
  };

  // Average active session length (seconds): first→last event within a session.
  const durRow = one(
    `SELECT AVG(d) a FROM (
        SELECT (MAX(ts) - MIN(ts)) d FROM analytics_events WHERE ts >= ? GROUP BY session_id
     )`,
    since
  );
  range.avgSessionSec = Math.round((durRow.a || 0) / 1000);

  const totals = {
    users: one('SELECT COUNT(*) n FROM members').n,
    pro: one("SELECT COUNT(*) n FROM members WHERE plan = 'pro'").n,
  };

  // Daily visitors + views for the trend chart (local day buckets).
  const series = all(
    `SELECT ${tsBucket(win)} d,
            COUNT(DISTINCT session_id) visitors,
            SUM(CASE WHEN kind = 'view' THEN 1 ELSE 0 END) views
       FROM analytics_events WHERE ts >= ? GROUP BY d ORDER BY d`,
    since
  );

  // Signups per day, keyed by date, so the chart can overlay growth.
  const signupRows = all(
    `SELECT ${isoBucket(win)} d, COUNT(*) n FROM members WHERE created_at >= ? GROUP BY d`,
    sinceIso
  );
  const signupByDay = Object.fromEntries(signupRows.map((r) => [r.d, r.n]));

  const topPages = all(
    `SELECT path, COUNT(*) views, COUNT(DISTINCT session_id) visitors
       FROM analytics_events WHERE kind = 'view' AND ts >= ?
       GROUP BY path ORDER BY views DESC LIMIT 10`,
    since
  );

  // Where visitors are from (2-letter ISO country codes), by unique visitors.
  const topCountries = all(
    `SELECT country, COUNT(DISTINCT session_id) visitors
       FROM analytics_events WHERE ts >= ? AND country IS NOT NULL
       GROUP BY country ORDER BY visitors DESC LIMIT 10`,
    since
  );

  // Where visitors and signups came from, within the chosen window.
  const sources = sourceBreakdown(since, sinceIso);

  // Signed-in people active in the app (distinct accounts seen by the beacon).
  const activeUsers = (ms) => one('SELECT COUNT(DISTINCT user_id) n FROM analytics_events WHERE user_id IS NOT NULL AND ts >= ?', ms).n;
  const thisMonth = new Date().toISOString().slice(0, 7);
  const sevenAgoIso = new Date(now - 7 * DAY).toISOString();
  const usersWithBets = (min) => one('SELECT COUNT(*) n FROM (SELECT user_id FROM bets GROUP BY user_id HAVING COUNT(*) >= ?)', min).n;
  const oldUsers = one('SELECT COUNT(*) n FROM members WHERE created_at < ?', sevenAgoIso).n;
  const oldAndActive = one(
    `SELECT COUNT(DISTINCT u.id) n FROM members u JOIN analytics_events e ON e.user_id = u.id
      WHERE u.created_at < ? AND e.ts >= ?`, sevenAgoIso, now - 7 * DAY).n;
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);

  const engagement = {
    dau: activeUsers(todayMs),
    wau: activeUsers(now - 7 * DAY),
    mau: activeUsers(now - 30 * DAY),
    // Of people who signed up more than a week ago, how many were back this week.
    retention7: pct(oldAndActive, oldUsers),
    retentionBase: oldUsers,
    // Signup -> first bet -> regular use.
    withBet: usersWithBets(1),
    withFive: usersWithBets(5),
    withTen: usersWithBets(10),
    betsToday: one('SELECT COUNT(*) n FROM bets WHERE created_at >= ?', todayIso).n,
    betsRange: one('SELECT COUNT(*) n FROM bets WHERE created_at >= ?', sinceIso).n,
    betsTotal: one('SELECT COUNT(*) n FROM bets').n,
    scansThisMonth: one('SELECT COALESCE(SUM(scan_count), 0) n FROM members WHERE scan_month = ?', thisMonth).n,
    shares: one('SELECT COUNT(*) n FROM shares').n,
    // Logged-out landing-page visitors vs the signups they produced.
    landingVisitors: one("SELECT COUNT(DISTINCT session_id) n FROM analytics_events WHERE kind = 'view' AND path = '/' AND user_id IS NULL AND ts >= ?", since).n,
  };

  // AI reads (paid calls): today, this and last calendar month (UTC, like the provider's billing), by source.
  const nd = new Date(now);
  const monthStart = Date.UTC(nd.getUTCFullYear(), nd.getUTCMonth(), 1);
  const lastMonthStart = Date.UTC(nd.getUTCFullYear(), nd.getUTCMonth() - 1, 1);
  const cnt = (from, to = Infinity) => one('SELECT COUNT(*) n, COALESCE(SUM(tokens_in), 0) ti, COALESCE(SUM(tokens_out), 0) tout FROM ai_reads WHERE at >= ? AND at < ?', from, to === Infinity ? 9e15 : to);
  const thisM = cnt(monthStart), lastM = cnt(lastMonthStart, monthStart);
  const aiReads = {
    today: cnt(todayMs).n,
    month: thisM.n,
    lastMonth: lastM.n,
    tokensIn: thisM.ti,
    tokensOut: thisM.tout,
    bySource: Object.fromEntries(all('SELECT source, COUNT(*) n FROM ai_reads WHERE at >= ? GROUP BY source', monthStart).map((r) => [r.source, r.n])),
    // The last 30 days, one bar a day (your time zone), gaps filled with zero.
    daily: (() => {
      const from = todayMs - 29 * DAY;
      const rows = all('SELECT at FROM ai_reads WHERE at >= ?', from);
      const byDay = new Map();
      for (const r of rows) { const k = Math.floor((r.at - from) / DAY); byDay.set(k, (byDay.get(k) || 0) + 1); }
      return Array.from({ length: 30 }, (_, i) => ({ d: new Date(from + i * DAY - win.tz * 60000).toISOString().slice(0, 10), v: byDay.get(i) || 0 }));
    })(),
  };

  res.json({
    generatedAt: now,
    aiReads,
    engagement,
    days,
    liveNow,
    livePages,
    today,
    range,
    totals,
    window: { today: win.today, label: win.label },
    series: (win.today
      ? fillWindow(win, []).map(({ d }) => series.find((x) => x.d === d) || { d, visitors: 0, views: 0 })
      : series
    ).map((s) => ({ ...s, signups: signupByDay[s.d] || 0 })),
    topPages,
    topCountries,
    sources,
    funnel: funnelStats(win, sources),
  });
});

// ---- Deep dives ------------------------------------------------------------
// Tapping a tile on the Insights page opens one of these. Each returns the same
// shape so the client can render any of them with one component:
//   { title, summary: [{label, value}], series?: {label, unit, data: [{d, v}]},
//     lists: [{title, page?, rows: [{label, value, sub?}]}] }
const MONTH_KEY = () => new Date().toISOString().slice(0, 7);

// Fill gaps so a chart shows quiet days as zero rather than skipping them.
function fillDays(rows, days) {
  const map = new Map(rows.map((r) => [r.d, r.v]));
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(Date.now() - i * DAY);
    const d = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    out.push({ d, v: map.get(d) || 0 });
  }
  return out;
}
const ago = (ms) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 129600) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};
const ago_iso = (iso) => ago(Date.parse(iso));
const pctStr = (a, b) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '0%');

// Visitors (distinct browsers) and signups per source over a window, busiest first.
const DIRECT = 'Direct / unknown';
function sourceBreakdown(since, sinceIso) {
  const map = new Map();
  const row = (s) => { if (!map.has(s)) map.set(s, { source: s, visitors: 0, signups: 0 }); return map.get(s); };
  for (const r of all("SELECT COALESCE(source, ?) s, COUNT(DISTINCT session_id) n FROM analytics_events WHERE ts >= ? GROUP BY s", DIRECT, since)) row(r.s).visitors = r.n;
  for (const r of all("SELECT COALESCE(signup_source, ?) s, COUNT(*) n FROM members WHERE created_at >= ? GROUP BY s", DIRECT, sinceIso)) row(r.s).signups = r.n;
  return [...map.values()].sort((a, b) => b.visitors - a.visitors || b.signups - a.signups);
}

const DETAILS = {
  sources(win) {
    const list = sourceBreakdown(win.since, win.sinceIso);
    const x = list.find((r) => r.source === 'X / Twitter') || { visitors: 0, signups: 0 };
    const total = list.reduce((n, r) => n + r.visitors, 0);
    return {
      title: `Traffic sources · ${win.label}`,
      summary: [
        { label: 'From X / Twitter', value: x.visitors },
        { label: 'X signups', value: x.signups },
        { label: 'All visitors', value: total },
      ],
      lists: [{
        title: 'Where visitors came from',
        rows: list.map((r) => ({ label: r.source, value: r.visitors, sub: `${r.signups} signup${r.signups === 1 ? '' : 's'} · ${pctStr(r.visitors, total)} of visitors` })),
      }],
    };
  },
  live() {
    const liveSince = Date.now() - 3 * 60 * 1000;
    const recent = all(
      `SELECT e.session_id, e.path, e.ts, e.country, u.username
         FROM analytics_events e LEFT JOIN members u ON u.id = e.user_id
        WHERE e.kind = 'view' AND e.ts >= ? ORDER BY e.ts DESC LIMIT 200`,
      Date.now() - 30 * 60 * 1000
    );
    const seen = new Set();
    const sessions = [];
    for (const r of recent) {
      if (seen.has(r.session_id)) continue;
      seen.add(r.session_id);
      sessions.push(r);
      if (sessions.length >= 15) break;
    }
    const byPage = all(
      `SELECT path label, COUNT(DISTINCT session_id) value FROM analytics_events
        WHERE kind = 'view' AND ts >= ? GROUP BY path ORDER BY value DESC LIMIT 10`, liveSince);
    return {
      title: 'Online now',
      summary: [
        { label: 'Online now', value: one('SELECT COUNT(DISTINCT session_id) n FROM analytics_events WHERE ts >= ?', liveSince).n },
        { label: 'Signed in', value: one('SELECT COUNT(DISTINCT session_id) n FROM analytics_events WHERE ts >= ? AND user_id IS NOT NULL', liveSince).n },
        { label: 'Seen in last 30 min', value: sessions.length >= 15 ? '15+' : sessions.length },
      ],
      lists: [
        { title: 'Where they are right now', page: true, rows: byPage },
        { title: 'Latest visits (last 30 min)', page: true, rows: sessions.map((r) => ({
          label: r.path, value: ago(r.ts),
          sub: `${r.username || 'Not signed in'}${r.country ? ' · ' + r.country : ''}` })) },
      ],
    };
  },

  visitors(win) {
    const { since } = win;
    const series = all(`SELECT ${tsBucket(win)} d, COUNT(DISTINCT session_id) v FROM analytics_events WHERE ts >= ? GROUP BY d`, since);
    const total = one('SELECT COUNT(DISTINCT session_id) n FROM analytics_events WHERE ts >= ?', since).n;
    const signedIn = one('SELECT COUNT(DISTINCT session_id) n FROM analytics_events WHERE ts >= ? AND user_id IS NOT NULL', since).n;
    return {
      title: `Visitors · ${win.label}`,
      summary: [
        { label: 'Visitors', value: total },
        { label: 'Signed in', value: `${signedIn} (${pctStr(signedIn, total)})` },
        { label: 'Logged out', value: total - signedIn },
      ],
      series: { label: win.today ? 'Visitors per hour' : 'Visitors per day', hourly: win.today, data: fillWindow(win, series) },
      lists: [
        { title: 'Where they landed first', page: true, rows: all(
          `SELECT path label, COUNT(*) value FROM (
              SELECT session_id, path, MIN(ts) FROM analytics_events
               WHERE kind = 'view' AND ts >= ? GROUP BY session_id)
            GROUP BY path ORDER BY value DESC LIMIT 10`, since) },
        { title: 'Countries', rows: all(
          `SELECT country label, COUNT(DISTINCT session_id) value FROM analytics_events
            WHERE ts >= ? AND country IS NOT NULL GROUP BY country ORDER BY value DESC LIMIT 10`, since) },
      ],
    };
  },

  views(win) {
    const { since, days } = win;
    const series = all(`SELECT ${tsBucket(win)} d, COUNT(*) v FROM analytics_events WHERE kind = 'view' AND ts >= ? GROUP BY d`, since);
    const views = one("SELECT COUNT(*) n FROM analytics_events WHERE kind = 'view' AND ts >= ?", since).n;
    const visitors = one('SELECT COUNT(DISTINCT session_id) n FROM analytics_events WHERE ts >= ?', since).n;
    return {
      title: `Page views · ${win.label}`,
      summary: [
        { label: 'Page views', value: views },
        { label: 'Per visitor', value: visitors ? (views / visitors).toFixed(1) : '0' },
        ...(win.today ? [] : [{ label: 'Per day', value: (views / days).toFixed(1) }]),
      ],
      series: { label: win.today ? 'Views per hour' : 'Views per day', hourly: win.today, data: fillWindow(win, series) },
      lists: [
        { title: 'Pages', page: true, rows: all(
          `SELECT path label, COUNT(*) value FROM analytics_events
            WHERE kind = 'view' AND ts >= ? GROUP BY path ORDER BY value DESC LIMIT 15`, since) },
      ],
    };
  },

  signups(win) {
    const { sinceIso } = win;
    const series = all(`SELECT ${isoBucket(win)} d, COUNT(*) v FROM members WHERE created_at >= ? GROUP BY d`, sinceIso);
    const recent = all(
      `SELECT u.username, u.plan, u.created_at,
              (SELECT COUNT(*) FROM bets b WHERE b.user_id = u.id) bets,
              (SELECT MAX(ts) FROM analytics_events e WHERE e.user_id = u.id) seen
         FROM members u ORDER BY u.created_at DESC LIMIT 25`);
    return {
      title: 'Signups',
      summary: [
        { label: win.today ? 'Today' : `Last ${win.days} days`, value: one('SELECT COUNT(*) n FROM members WHERE created_at >= ?', sinceIso).n },
        { label: 'All time', value: one('SELECT COUNT(*) n FROM members').n },
        { label: 'On Pro', value: one("SELECT COUNT(*) n FROM members WHERE plan = 'pro'").n },
      ],
      series: { label: win.today ? 'Signups per hour' : 'Signups per day', hourly: win.today, data: fillWindow(win, series) },
      lists: [
        { title: 'Newest accounts', rows: recent.map((r) => ({
          label: r.username, value: `${r.bets} bet${r.bets === 1 ? '' : 's'}`,
          sub: `${r.plan === 'pro' ? 'Pro · ' : ''}joined ${ago_iso(r.created_at)}${r.seen ? ' · last seen ' + ago(r.seen) : ' · never seen'}` })) },
      ],
    };
  },

  active(win) {
    const { now, since } = win;
    const series = all(`SELECT ${tsBucket(win)} d, COUNT(DISTINCT user_id) v FROM analytics_events WHERE user_id IS NOT NULL AND ts >= ? GROUP BY d`, since);
    const au = (ms) => one('SELECT COUNT(DISTINCT user_id) n FROM analytics_events WHERE user_id IS NOT NULL AND ts >= ?', ms).n;
    const top = all(
      `SELECT u.username, COUNT(*) events, MAX(e.ts) seen,
              (SELECT COUNT(*) FROM bets b WHERE b.user_id = u.id) bets
         FROM analytics_events e JOIN members u ON u.id = e.user_id
        WHERE e.ts >= ? GROUP BY u.id ORDER BY events DESC LIMIT 15`, since);
    return {
      title: 'Active users',
      summary: [
        { label: 'Today', value: au(win.todayMs) },
        { label: '7 days', value: au(now - 7 * DAY) },
        { label: '30 days', value: au(now - 30 * DAY) },
      ],
      series: { label: win.today ? 'Active users per hour' : 'Active users per day', hourly: win.today, data: fillWindow(win, series) },
      lists: [
        { title: `Most active · ${win.label}`, rows: top.map((r) => ({
          label: r.username, value: `${r.events} actions`, sub: `${r.bets} bets · last seen ${ago(r.seen)}` })) },
      ],
    };
  },

  retention() {
    const now = Date.now();
    const weeks = all(
      `SELECT date(substr(created_at, 1, 10), '-6 days', 'weekday 1') wk, COUNT(*) signed,
              SUM(CASE WHEN EXISTS (SELECT 1 FROM analytics_events e WHERE e.user_id = members.id AND e.ts >= ?) THEN 1 ELSE 0 END) active
         FROM members GROUP BY wk ORDER BY wk DESC LIMIT 8`, now - 7 * DAY);
    const totalSigned = weeks.reduce((s, w) => s + w.signed, 0);
    const totalActive = weeks.reduce((s, w) => s + w.active, 0);
    return {
      title: 'Did they come back?',
      summary: [
        { label: 'Active this week', value: totalActive },
        { label: 'Signed up (last 8 weeks)', value: totalSigned },
        { label: 'Rate', value: pctStr(totalActive, totalSigned) },
      ],
      lists: [
        { title: 'By signup week (still active in the last 7 days)', rows: weeks.map((w) => ({
          label: `Week of ${new Date(w.wk + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`,
          value: pctStr(w.active, w.signed), sub: `${w.active} of ${w.signed} signed up` })) },
      ],
    };
  },

  pro() {
    const total = one('SELECT COUNT(*) n FROM members').n;
    const pro = one("SELECT COUNT(*) n FROM members WHERE plan = 'pro'").n;
    const proUsers = all(
      `SELECT u.username, u.created_at, (SELECT COUNT(*) FROM bets b WHERE b.user_id = u.id) bets
         FROM members u WHERE u.plan = 'pro' ORDER BY u.created_at DESC LIMIT 25`);
    const heavyFree = all(
      `SELECT u.username, COUNT(*) bets FROM members u JOIN bets b ON b.user_id = u.id
        WHERE u.plan != 'pro' GROUP BY u.id ORDER BY bets DESC LIMIT 10`);
    return {
      title: 'Pro conversion',
      summary: [
        { label: 'On Pro', value: pro }, { label: 'Free', value: total - pro },
        { label: 'Conversion', value: pctStr(pro, total) },
      ],
      lists: [
        { title: 'Pro accounts', rows: proUsers.map((r) => ({ label: r.username, value: `${r.bets} bets`, sub: `joined ${ago_iso(r.created_at)}` })) },
        { title: 'Heaviest free users (likeliest to upgrade)', rows: heavyFree.map((r) => ({ label: r.username, value: `${r.bets} bets` })) },
      ],
    };
  },

  bets(win) {
    const { sinceIso } = win;
    const series = all(`SELECT ${isoBucket(win)} d, COUNT(*) v FROM bets WHERE created_at >= ? GROUP BY d`, sinceIso);
    return {
      title: 'Bets logged',
      summary: [
        { label: 'Today', value: one('SELECT COUNT(*) n FROM bets WHERE created_at >= ?', new Date(win.todayMs).toISOString()).n },
        ...(win.today ? [] : [{ label: `${win.days} days`, value: one('SELECT COUNT(*) n FROM bets WHERE created_at >= ?', sinceIso).n }]),
        { label: 'All time', value: one('SELECT COUNT(*) n FROM bets').n },
      ],
      series: { label: win.today ? 'Bets logged per hour' : 'Bets logged per day', hourly: win.today, data: fillWindow(win, series) },
      lists: [
        { title: `Sports · ${win.label}`, rows: all(
          `SELECT COALESCE(NULLIF(sport, ''), 'No sport') label, COUNT(*) value FROM bets
            WHERE created_at >= ? GROUP BY label ORDER BY value DESC LIMIT 10`, sinceIso) },
        { title: `Bookmakers · ${win.label}`, rows: all(
          `SELECT COALESCE(NULLIF(bookmaker, ''), 'No bookmaker') label, COUNT(*) value FROM bets
            WHERE created_at >= ? GROUP BY label ORDER BY value DESC LIMIT 10`, sinceIso) },
        { title: `Who is logging most · ${win.label}`, rows: all(
          `SELECT u.username label, COUNT(*) value FROM bets b JOIN members u ON u.id = b.user_id
            WHERE b.created_at >= ? GROUP BY u.id ORDER BY value DESC LIMIT 10`, sinceIso) },
      ],
    };
  },

  scans() {
    const m = MONTH_KEY();
    const top = all(
      `SELECT username label, scan_count value, plan FROM members
        WHERE scan_month = ? AND scan_count > 0 ORDER BY scan_count DESC LIMIT 15`, m);
    return {
      title: 'AI scans this month',
      summary: [
        { label: 'Scans', value: one('SELECT COALESCE(SUM(scan_count), 0) n FROM members WHERE scan_month = ?', m).n },
        { label: 'People scanning', value: top.length >= 15 ? '15+' : top.length },
        { label: 'On free plan', value: one("SELECT COUNT(*) n FROM members WHERE scan_month = ? AND scan_count > 0 AND plan != 'pro'", m).n },
      ],
      lists: [{ title: 'Most scans', rows: top.map((r) => ({ label: r.label, value: r.value, sub: r.plan === 'pro' ? 'Pro' : 'Free' })) }],
    };
  },

  shares() {
    const rows = all(
      `SELECT u.username, s.created_at FROM shares s JOIN members u ON u.id = s.user_id
        ORDER BY s.created_at DESC LIMIT 20`);
    return {
      title: 'Public records shared',
      summary: [{ label: 'Shared records', value: one('SELECT COUNT(*) n FROM shares').n }],
      lists: [{ title: 'Latest', rows: rows.map((r) => ({ label: r.username, value: ago_iso(r.created_at) })) }],
    };
  },

  session(win) {
    const { since } = win;
    const sess = all(
      `SELECT ${tsBucket(win, 'MIN(ts)')} d, (MAX(ts) - MIN(ts)) / 1000 sec FROM analytics_events
        WHERE ts >= ? GROUP BY session_id`, since);
    const buckets = [['Under 10s', 0, 10], ['10–60s', 10, 60], ['1–5 min', 60, 300], ['5–15 min', 300, 900], ['15 min +', 900, Infinity]];
    const byDay = new Map();
    for (const r of sess) { const x = byDay.get(r.d) || { t: 0, n: 0 }; x.t += r.sec; x.n++; byDay.set(r.d, x); }
    const series = [...byDay.entries()].map(([d, x]) => ({ d, v: Math.round(x.t / x.n) }));
    const avg = sess.length ? Math.round(sess.reduce((t, r) => t + r.sec, 0) / sess.length) : 0;
    const sorted = sess.map((r) => r.sec).sort((a, b) => a - b);
    return {
      title: 'Time on app',
      summary: [
        { label: 'Average visit', value: `${Math.floor(avg / 60)}m ${avg % 60}s` },
        { label: 'Typical (median)', value: `${Math.floor((sorted[Math.floor(sorted.length / 2)] || 0) / 60)}m ${(sorted[Math.floor(sorted.length / 2)] || 0) % 60}s` },
        { label: 'Visits', value: sess.length },
      ],
      series: { label: win.today ? 'Average visit length per hour (seconds)' : 'Average visit length per day (seconds)', unit: 's', hourly: win.today, data: fillWindow(win, series) },
      lists: [{ title: 'How long visits last', rows: buckets.map(([label, lo, hi]) => ({
        label, value: sess.filter((r) => r.sec >= lo && r.sec < hi).length })) }],
    };
  },
};

router.get('/detail', (req, res) => {
  const fn = DETAILS[String(req.query.metric || '')];
  if (!fn) return res.status(400).json({ error: 'Unknown metric' });
  try {
    res.json(fn(windowOf(req)));
  } catch (e) {
    console.error('admin detail failed', e);
    res.status(500).json({ error: 'Could not load that breakdown' });
  }
});

// ---- User management --------------------------------------------------------
// The owner can see every account and delete the ones that are really just their
// own test accounts. Owner accounts (ADMIN_EMAILS) can never be deleted here.
router.get('/users', (req, res) => {
  const rows = all(
    `SELECT u.id, u.email, u.username, u.created_at, u.plan, u.sub_status, u.signup_source,
            (SELECT COUNT(*) FROM bets b WHERE b.user_id = u.id) AS bets,
            (SELECT MAX(e.ts) FROM analytics_events e WHERE e.user_id = u.id) AS last_seen,
            (SELECT COUNT(*) FROM shares s WHERE s.user_id = u.id AND s.enabled = 1) AS shared,
            (SELECT s.listed FROM shares s WHERE s.user_id = u.id) AS listed,
            (SELECT s.blocked FROM shares s WHERE s.user_id = u.id) AS blocked,
            (SELECT COUNT(*) FROM follows f WHERE f.followed_id = u.id) AS followers
       FROM members u ORDER BY u.created_at DESC`
  );
  res.json({
    users: rows.map((u) => ({
      id: u.id,
      email: u.email,
      username: u.username,
      createdAt: u.created_at,
      plan: u.plan || 'free',
      paying: ['active', 'trialing', 'past_due'].includes(u.sub_status),
      source: u.signup_source || null,
      bets: u.bets,
      lastSeen: u.last_seen || null,
      owner: isAdminEmail(u.email),
      you: u.id === req.userId,
      shared: !!u.shared,
      listed: !!u.listed,
      blocked: !!u.blocked,
      followers: u.followers,
    })),
  });
});

// Moderation: hide an account from the community (directory, follow, feed) if its
// public name or page is unsuitable. Its share link stops working too.
router.post('/users/:id/community-block', (req, res) => {
  const share = one('SELECT public_id FROM shares WHERE user_id = ?', req.params.id);
  if (!share) return res.status(404).json({ error: 'That account has no share page.' });
  const blocked = req.body?.blocked ? 1 : 0;
  db.prepare('UPDATE shares SET blocked = ?, listed = CASE WHEN ? = 1 THEN 0 ELSE listed END WHERE user_id = ?')
    .run(blocked, blocked, req.params.id);
  res.json({ blocked: !!blocked });
});

// Permanently delete one account: stops any Stripe subscription first, then removes
// the account (its bets, trackers, settings and shares go with it) and the usage
// history of the browsers it signed in on. The caller must retype the account's
// email, so a mis-tap can't remove the wrong person.
router.delete('/users/:id', async (req, res) => {
  const user = one('SELECT id, email, username, stripe_customer_id FROM members WHERE id = ?', req.params.id);
  if (!user) return res.status(404).json({ error: 'That account no longer exists.' });
  if (user.id === req.userId || isAdminEmail(user.email)) {
    return res.status(403).json({ error: 'Owner accounts can’t be deleted from here.' });
  }
  const typed = String(req.body?.email || '').trim().toLowerCase();
  if (typed !== user.email.toLowerCase()) {
    return res.status(400).json({ error: 'The email you typed doesn’t match this account.' });
  }
  try {
    await cancelAllSubscriptions(user.stripe_customer_id);
  } catch (e) {
    console.error('[admin] could not cancel subscription for', user.email, e.message);
    return res.status(502).json({ error: 'Couldn’t cancel this account’s subscription, so it has not been deleted. Try again in a minute.' });
  }
  db.prepare(
    `DELETE FROM analytics_events WHERE session_id IN (
       SELECT DISTINCT session_id FROM analytics_events WHERE user_id = ?)`
  ).run(user.id);
  db.prepare('DELETE FROM users WHERE id = ?').run(user.id); // cascades
  console.log(`[admin] ${req.userId} deleted account ${user.email}`);
  res.json({ ok: true });
});

// ---- Email to users ---------------------------------------------------------
// Tips/reminder emails to everyone who hasn't unsubscribed. Always send yourself
// a test first. A daily cap keeps it inside the mail provider's free allowance.
const DAILY_CAP = Number(process.env.MAIL_DAILY_CAP) || 90;
const clean = (b) => ({ subject: String(b?.subject || '').trim().slice(0, 150), message: String(b?.message || '').trim().slice(0, 5000) });

router.get('/email/audience', (_req, res) => {
  res.json({ recipients: recipients().length, unsubscribed: optedOutCount(), cap: DAILY_CAP, configured: emailEnabled, job: jobStatus() });
});

router.post('/email/test', async (req, res) => {
  const { subject, message } = clean(req.body);
  if (!subject || !message) return res.status(400).json({ error: 'Add a subject and a message first.' });
  if (!emailEnabled) return res.status(400).json({ error: 'Email isn’t set up on the server (no SMTP settings).' });
  const me = one('SELECT id, email, username FROM members WHERE id = ?', req.userId);
  const r = await sendMail({ to: me.email, ...campaignEmail({ user: me, subject, message }) });
  if (!r.delivered) return res.status(502).json({ error: 'The test email couldn’t be sent. Check Render’s logs for “[mailer]”.' });
  res.json({ ok: true, to: me.email });
});

router.post('/email/send', async (req, res) => {
  const { subject, message } = clean(req.body);
  if (!subject || !message) return res.status(400).json({ error: 'Add a subject and a message first.' });
  if (!emailEnabled) return res.status(400).json({ error: 'Email isn’t set up on the server (no SMTP settings).' });
  if (String(req.body?.confirm || '').trim().toUpperCase() !== 'SEND') return res.status(400).json({ error: 'Type SEND to confirm.' });
  const to = recipients();
  if (to.length === 0) return res.status(400).json({ error: 'Nobody to send to: everyone has unsubscribed.' });
  if (to.length > DAILY_CAP) return res.status(400).json({ error: `That’s ${to.length} people, over the daily limit of ${DAILY_CAP} for the mail plan. Raise MAIL_DAILY_CAP only if your plan allows more.` });
  try {
    const r = await runCampaign({ subject, message, to });
    console.log(`[admin] ${req.userId} started campaign ${r.campaign} to ${r.total} people`);
    res.json({ ok: true, total: r.total });
  } catch (e) {
    res.status(409).json({ error: e.message });
  }
});

router.get('/email/status', (_req, res) => res.json({ job: jobStatus() }));

// ---- Check the Telegram tip reader -------------------------------------------------------
// Runs a set of realistic sample posts through the REAL AI reader and says which it got right and wrong.
// Uses one AI read per sample, so it asks first and can't be run twice in quick succession.
let selfTest = { running: false, last: 0 };
router.get('/tip-selftest', (_req, res) => res.json({
  cases: TIP_CASES.length, ai: !!config.anthropic.apiKey, max: MAX_GENERATED,
  categories: TIP_CATEGORIES.map((c) => ({ key: c.key, label: c.label, fixed: !!c.fixed, types: c.types.map(([key, label]) => ({ key, label })) })),
}));
router.post('/tip-selftest', async (req, res) => {
  if (!config.anthropic.apiKey) return res.status(400).json({ error: 'AI reading isn’t switched on on this server.' });
  if (req.body?.confirm !== true) return res.status(400).json({ error: 'Confirm to run it.' });
  if (selfTest.running) return res.status(409).json({ error: 'A test is already running.' });
  if (Date.now() - selfTest.last < 30_000) return res.status(429).json({ error: 'Give it half a minute before running it again.' });
  // Either the fixed set, or samples built to order: a category, how many, and which kinds of bet.
  // A bad request is refused here, before anything is read or the cool-down starts.
  const { category, count, types, seed } = req.body || {};
  const custom = category && category !== 'standard';
  const sd = Number.isFinite(Number(seed)) && Number(seed) > 0 ? Math.floor(Number(seed)) : Date.now() % 1_000_000_000;
  let cases = null;
  if (custom) {
    try { cases = generateCases({ category, count, types, seed: sd }); }
    catch (e) { return res.status(400).json({ error: e.message }); }
  }
  selfTest.running = true;
  try {
    if (!custom) return res.json({ ...(await runTipSelfTest()), category: 'standard' });
    res.json({ ...(await runTipSelfTest({ cases, concurrency: 5 })), category, seed: sd });
  } catch (e) {
    console.error('[admin] tip self-test failed', e);
    res.status(500).json({ error: 'The test couldn’t run.' });
  } finally {
    selfTest = { running: false, last: Date.now() };
  }
});

export default router;
