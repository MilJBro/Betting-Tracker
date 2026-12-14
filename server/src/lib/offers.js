// Free bets and boosts: shaping rows for the app, and the "this is about to run out" reminder.
import { db } from './db.js';
import { pushToUser } from './push.js';
import { quietNow } from './telegramBot.js';

/** Today's date in the UK, as YYYY-MM-DD. Expiry days are UK calendar days. */
export function ukToday(now = Date.now()) {
  return new Date(now).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
}

function dayNumber(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

/** Whole days from today until the expiry date (0 = today, negative = already expired), or null if none. */
export function daysLeft(expiresOn, now = Date.now()) {
  if (!expiresOn) return null;
  return dayNumber(expiresOn) - dayNumber(ukToday(now));
}

export function shapeOffer(row, now = Date.now()) {
  const left = daysLeft(row.expires_on, now);
  const used = row.status === 'used';
  return {
    id: row.id,
    kind: row.kind,
    bookmaker: row.bookmaker || '',
    amount: row.amount,
    boostPct: row.boost_pct,
    note: row.note || '',
    expiresOn: row.expires_on || null,
    status: row.status,
    usedAt: row.used_at || null,
    createdAt: row.created_at,
    daysLeft: left,
    expired: !used && left != null && left < 0,
  };
}

export function summarise(offers) {
  const live = offers.filter((o) => o.status === 'active' && !o.expired);
  return {
    activeCount: live.length,
    freeBetTotal: Math.round(live.filter((o) => o.kind === 'free_bet').reduce((s, o) => s + (o.amount || 0), 0) * 100) / 100,
    expiringSoon: live.filter((o) => o.daysLeft != null && o.daysLeft <= 2).length,
  };
}

function describe(o) {
  const who = o.bookmaker || 'an offer';
  const what = o.kind === 'free_bet' && o.amount ? `£${Number(o.amount).toFixed(o.amount % 1 ? 2 : 0)} free bet`
    : o.kind === 'boost' && o.boost_pct ? `${Number(o.boost_pct)}% boost`
    : (o.note || 'offer');
  return o.bookmaker ? `${o.bookmaker} ${what}` : (what === 'offer' ? who : what);
}

/** One push per person (not per offer): anything that runs out today or tomorrow and hasn't been flagged yet.
 *  Not during quiet hours, and only for people with reminders on. */
export async function remindExpiringOffers(now = Date.now()) {
  if (quietNow(now)) return 0;
  const today = ukToday(now);
  const rows = db.prepare(
    `SELECT o.* FROM offers o
     WHERE o.status = 'active' AND o.reminded_at IS NULL AND o.expires_on IS NOT NULL
       AND o.user_id IN (SELECT user_id FROM push_subscriptions WHERE reminders = 1)`
  ).all().filter((o) => {
    const left = dayNumber(o.expires_on) - dayNumber(today);
    return left >= 0 && left <= 1;
  });
  const byUser = new Map();
  for (const o of rows) (byUser.get(o.user_id) || byUser.set(o.user_id, []).get(o.user_id)).push(o);

  let sent = 0;
  for (const [uid, list] of byUser) {
    list.sort((a, b) => a.expires_on.localeCompare(b.expires_on));
    const first = list[0];
    const when = first.expires_on === today ? 'today' : 'tomorrow';
    const body = list.length === 1
      ? `Your ${describe(first)} runs out ${when}. Tap to use it.`
      : `${describe(first)} runs out ${when}, and ${list.length - 1} more soon. Tap to see them.`;
    const ok = await pushToUser(uid, { title: 'An offer is about to run out', body, url: '/offers', tag: 'offers' });
    if (ok) {
      const stamp = new Date(now).toISOString();
      for (const o of list) db.prepare('UPDATE offers SET reminded_at = ? WHERE id = ?').run(stamp, o.id);
      sent++;
    }
  }
  return sent;
}
