// Racing runs on UK clock time. These helpers turn "a UK date + HH:MM" into a real instant, and back,
// without caring what time zone the server itself is in (Render runs in UTC).
const fmtCache = new Map();
function fmt(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }));
  }
  return fmtCache.get(tz);
}
function partsIn(tz, ms) {
  const o = {};
  for (const p of fmt(tz).formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour, mi: +o.minute };
}

export const TZ = 'Europe/London';

/** UK calendar date (YYYY-MM-DD) of an instant. */
export function ukDate(ms = Date.now()) {
  const p = partsIn(TZ, ms);
  return `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** The date after (or before) a YYYY-MM-DD date. */
export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** The instant (ms) when the UK clock reads `HH:MM` on `date`. */
export function ukClockToMs(date, hhmm) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  // Work out the UK offset at that moment (0 in winter, 1h in summer) and correct for it.
  const p = partsIn(TZ, guess);
  const shown = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
  return guess - (shown - guess);
}

export function isDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}
