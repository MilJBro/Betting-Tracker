// A stand-in racing data feed. It makes up a believable day of racing (meetings, races, runners, moving
// prices, non-runners, abandonments and results) so the whole racing section can be built and tested
// before a real data supplier is chosen. EVERYTHING here is invented and is labelled "demo" in the app.
//
// It is a pure function of (date, now): the same date always gives the same meetings, horses and
// underlying strengths, and "now" only decides what has happened by then (prices drift, runners get
// withdrawn, the race goes off, the result is in). That makes it easy to test, and a restart or a
// second server instance shows exactly the same card.
import { ukClockToMs } from './time.js';

// --- tiny seeded random numbers -------------------------------------------------------------------
function hash(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}
function rng(seed) {
  let a = hash(seed)();
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const between = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// --- the fixture list -----------------------------------------------------------------------------
const COURSES = [
  { name: 'Ascot', country: 'GB', code: 'flat-turf', goings: ['Good', 'Good to Firm', 'Good to Soft'] },
  { name: 'Cheltenham', country: 'GB', code: 'jumps', goings: ['Good to Soft', 'Soft', 'Heavy'] },
  { name: 'Kempton', country: 'GB', code: 'aw', goings: ['Standard'], evening: true },
  { name: 'Newcastle', country: 'GB', code: 'aw', goings: ['Standard to Slow'], evening: true },
  { name: 'Wolverhampton', country: 'GB', code: 'aw', goings: ['Standard'], evening: true },
  { name: 'Lingfield', country: 'GB', code: 'aw', goings: ['Standard'] },
  { name: 'Doncaster', country: 'GB', code: 'flat-turf', goings: ['Good', 'Good to Soft', 'Soft'] },
  { name: 'Haydock', country: 'GB', code: 'jumps', goings: ['Soft', 'Good to Soft'] },
  { name: 'Sandown', country: 'GB', code: 'jumps', goings: ['Good', 'Soft'] },
  { name: 'Musselburgh', country: 'GB', code: 'flat-turf', goings: ['Good', 'Good to Firm'] },
  { name: 'Leopardstown', country: 'IRE', code: 'jumps', goings: ['Soft', 'Yielding'] },
  { name: 'Naas', country: 'IRE', code: 'jumps', goings: ['Soft', 'Heavy'] },
  { name: 'Fairyhouse', country: 'IRE', code: 'jumps', goings: ['Yielding', 'Soft'] },
  { name: 'Dundalk', country: 'IRE', code: 'aw', goings: ['Standard'], evening: true },
];

const FLAT_NAMES = ['Maiden Stakes', 'Handicap', 'Novice Stakes', 'Claiming Stakes', 'Conditions Stakes', 'Fillies’ Handicap', 'Nursery Handicap', 'Listed Stakes'];
const HURDLE_NAMES = ['Maiden Hurdle', 'Novices’ Hurdle', 'Handicap Hurdle', 'Juvenile Hurdle', 'Conditions Hurdle', 'Mares’ Hurdle'];
const CHASE_NAMES = ['Novices’ Chase', 'Handicap Chase', 'Beginners’ Chase', 'Conditions Chase', 'Hunters’ Chase'];
const SPONSORS = ['Brightwater', 'Hartley & Sons', 'Old Mill', 'Greenfield', 'Corrib', 'Kingsmead', 'Northern Lights', 'Redcar Fox', 'Silverstream', 'Thornbury'];

const FIRST = ['Golden', 'Silent', 'Rapid', 'Lucky', 'Midnight', 'Wild', 'Royal', 'Crimson', 'Iron', 'Gentle', 'Bold', 'Dusty', 'Frosty', 'Hidden', 'Jolly', 'Kingly', 'Lazy', 'Mighty', 'Noble', 'Proud', 'Quiet', 'Restless', 'Stormy', 'Tender', 'Velvet', 'Windy', 'Amber', 'Copper', 'Emerald', 'Scarlet'];
const SECOND = ['Arrow', 'Harbour', 'Meadow', 'Thunder', 'Whisper', 'Lantern', 'Falcon', 'Prince', 'River', 'Ember', 'Anchor', 'Baron', 'Comet', 'Drifter', 'Echo', 'Flint', 'Glory', 'Heron', 'Jester', 'Knight', 'Legend', 'Mariner', 'Nectar', 'Orchid', 'Pilot', 'Quest', 'Raven', 'Spirit', 'Talisman', 'Voyager'];
const JOCKEYS = ['A. Doyle', 'B. Hughes', 'C. Moore', 'D. Fenwick', 'E. Walsh', 'F. Carter', 'G. Mullins', 'H. Quinn', 'I. Byrne', 'J. Sharpe', 'K. Whelan', 'L. Dempsey', 'M. Atkins', 'N. Rowe', 'O. Leahy', 'P. Gilbert'];
const TRAINERS = ['R. Hartnett', 'S. Coulthard', 'T. Penhaligon', 'U. Ashworth', 'V. Brennan', 'W. Lacey', 'X. Marlowe', 'Y. Delaney', 'Z. Hollis', 'A. Tindall', 'B. Garrity', 'C. Pemberton'];

// The usual bookmaker price ladder as fractions, so prices look like real ones (11/4, 7/2, 16/1 ...).
const LADDER = [
  [1, 5], [2, 9], [1, 4], [2, 7], [1, 3], [4, 11], [2, 5], [4, 9], [1, 2], [8, 15], [4, 7], [8, 13], [4, 6], [8, 11], [4, 5], [5, 6], [10, 11],
  [1, 1], [11, 10], [6, 5], [5, 4], [11, 8], [6, 4], [13, 8], [7, 4], [15, 8], [2, 1], [85, 40], [9, 4], [5, 2], [11, 4], [3, 1], [10, 3], [7, 2], [4, 1], [9, 2],
  [5, 1], [11, 2], [6, 1], [13, 2], [7, 1], [15, 2], [8, 1], [9, 1], [10, 1], [11, 1], [12, 1], [14, 1], [16, 1], [20, 1], [25, 1], [28, 1], [33, 1], [40, 1], [50, 1], [66, 1], [80, 1], [100, 1],
].map(([n, d]) => 1 + n / d);

function snap(dec) {
  const ld = Math.log(dec);
  let best = LADDER[0], err = Infinity;
  for (const v of LADDER) {
    const e = Math.abs(Math.log(v) - ld);
    if (e < err) { err = e; best = v; }
  }
  return best;
}

const PRICE_TICK_MS = 20_000;   // prices move on this beat
const COMPARE_TICKS = 3;        // the arrow compares with the price one minute earlier
const RUNNING_MS = 3 * 60_000;  // "Off" is shown for the first few minutes, then the result is in

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const hhmm = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

// --- the structure of a day (does not depend on "now") ---------------------------------------------
const dayCache = new Map();

function buildDay(date) {
  if (dayCache.has(date)) return dayCache.get(date);
  const r = rng('day:' + date);
  // Through the winter the turf flat tracks stage jumps racing instead.
  const month = Number(date.slice(5, 7));
  const winter = month >= 11 || month <= 3;
  const pool = COURSES.map((c) => (winter && c.code === 'flat-turf' ? { ...c, code: 'jumps' } : c));
  const count = between(r, 5, 7);
  const chosen = [];
  while (chosen.length < count && pool.length) chosen.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  chosen.sort((a, b) => a.name.localeCompare(b.name));

  const meetings = chosen.map((c) => {
    const mr = rng(`meeting:${date}:${c.name}`);
    const evening = !!c.evening && mr() < 0.7;
    const nRaces = between(mr, 5, 8);
    let t = evening ? between(mr, 16, 17) * 60 + pick(mr, [0, 15, 30, 45]) : between(mr, 12, 13) * 60 + pick(mr, [0, 10, 20, 30, 40]);
    const going = pick(mr, c.goings);
    const meetingId = `${date}~${slug(c.name)}`;

    // A rare meeting loses races: the track fails an inspection and everything from race `from` on is off.
    let abandonFrom = null, abandonReason = '';
    if (mr() < 0.07) {
      abandonFrom = mr() < 0.5 ? 0 : between(mr, 2, nRaces - 1);
      abandonReason = pick(mr, ['Waterlogged track', 'Frozen track', 'Failed inspection', 'Unsafe ground', 'Fog']);
    }

    const races = [];
    for (let i = 0; i < nRaces; i++) {
      const rr = rng(`race:${date}:${c.name}:${i}`);
      const time = hhmm(t);
      t += between(rr, 25, 35);
      const jumps = c.code === 'jumps';
      const kind = jumps ? (rr() < 0.55 ? 'Hurdle' : 'Chase') : 'Flat';
      const base = kind === 'Flat' ? pick(rr, FLAT_NAMES) : kind === 'Hurdle' ? pick(rr, HURDLE_NAMES) : pick(rr, CHASE_NAMES);
      const name = `${pick(rr, SPONSORS)} ${base}`;
      const handicap = /handicap/i.test(base);
      const dist = kind === 'Flat'
        ? pick(rr, ['5f', '6f', '7f', '1m', '1m2f', '1m4f', '2m'])
        : pick(rr, ['2m', '2m4f', '2m5f', '3m', '3m1f']);
      const cls = `Class ${between(rr, 2, 6)}`;
      const n = handicap ? between(rr, 8, 16) : between(rr, 5, 12);
      const offMs = ukClockToMs(date, time);

      const runners = [];
      const used = new Set();
      for (let k = 0; k < n; k++) {
        const hr = rng(`horse:${date}:${c.name}:${i}:${k}`);
        let nm = `${pick(hr, FIRST)} ${pick(hr, SECOND)}`;
        for (let guard = 0; used.has(nm) && guard < 20; guard++) nm = `${pick(hr, FIRST)} ${pick(hr, SECOND)}`;
        used.add(nm);
        // How good the horse is, as a relative strength. A few are well fancied, most are not.
        const weight = Math.exp(gauss(hr) * 0.85);
        const form = Array.from({ length: between(hr, 3, 6) }, () => pick(hr, ['1', '2', '3', '4', '5', '6', '7', '0', 'P', 'F'])).join('');
        // Some runners are withdrawn before the off; "lead" is how many minutes before the off it is announced.
        const withdrawn = hr() < 0.07;
        runners.push({
          number: k + 1,
          name: nm,
          jockey: pick(hr, JOCKEYS),
          trainer: pick(hr, TRAINERS),
          age: between(hr, kind === 'Flat' ? 2 : 4, 9),
          form,
          weight,
          phase1: hr() * 6.28, phase2: hr() * 6.28, speed1: 0.12 + hr() * 0.12, speed2: 0.4 + hr() * 0.3,
          luck: hr(),
          withdrawLeadMin: withdrawn ? between(hr, 25, 900) : null,
        });
      }
      // A race is never left with fewer than 4 runners just because of withdrawals.
      const keep = runners.filter((x) => x.withdrawLeadMin == null).length;
      if (keep < 4) for (const x of runners) if (x.withdrawLeadMin != null && runners.filter((y) => y.withdrawLeadMin == null).length < 4) x.withdrawLeadMin = null;

      races.push({
        id: `${meetingId}~${time.replace(':', '')}`,
        meetingId, time, offMs, name, distance: dist, going, kind, handicap, class: cls, runners,
        overround: 1.14 + rr() * 0.06,
        abandoned: abandonFrom != null && i >= abandonFrom,
        abandonAnnouncedMs: null,
      });
    }
    // Races after the first lost one are announced when the last good race finishes.
    // (a lost meeting is called off a few hours before the first race).
    if (abandonFrom != null) {
      const ann = abandonFrom > 0 ? races[abandonFrom - 1].offMs + RUNNING_MS : races[0].offMs - 4 * 3600_000;
      for (const rc of races) if (rc.abandoned) rc.abandonAnnouncedMs = ann;
    }

    return { id: meetingId, course: c.name, country: c.country, going, surface: c.code === 'aw' ? 'All-weather' : c.code === 'jumps' ? 'Turf, jumps' : 'Turf, flat', evening, abandonReason, races };
  });

  const day = { date, meetings };
  if (dayCache.size > 8) dayCache.delete(dayCache.keys().next().value);
  dayCache.set(date, day);
  return day;
}

// --- what things look like at a given moment --------------------------------------------------------
function activeAt(race, nowMs) {
  return race.runners.filter((x) => x.withdrawLeadMin == null || nowMs < race.offMs - x.withdrawLeadMin * 60_000);
}

function pricesAt(race, atMs) {
  const t = Math.min(atMs, race.offMs);
  const tick = Math.floor(t / PRICE_TICK_MS);
  const live = activeAt(race, t);
  const wobble = (x, k) => 0.10 * Math.sin(k * x.speed1 + x.phase1) + 0.05 * Math.sin(k * x.speed2 + x.phase2);
  const raw = live.map((x) => x.weight * Math.exp(-wobble(x, tick)));
  const sum = raw.reduce((a, b) => a + b, 0);
  const out = new Map();
  live.forEach((x, i) => out.set(x.number, snap(Math.max(1.2, sum / (raw[i] * race.overround)))));
  return out;
}

// The finishing order, decided by the horses' strengths and a dash of luck. Always the same for a race.
function finishOrder(race) {
  const live = activeAt(race, race.offMs);
  return live
    .map((x) => ({ x, key: -Math.log(Math.max(1e-9, x.luck)) / x.weight }))
    .sort((a, b) => a.key - b.key)
    .map((o) => o.x);
}

function ewTerms(race, runnerCount) {
  if (runnerCount < 5) return null;
  if (runnerCount <= 7) return { places: 2, fraction: '1/4' };
  if (race.handicap) {
    if (runnerCount >= 16) return { places: 4, fraction: '1/4' };
    return { places: 3, fraction: runnerCount >= 12 ? '1/4' : '1/5' };
  }
  return { places: 3, fraction: '1/5' };
}

function raceStatus(race, nowMs) {
  if (race.abandoned && nowMs >= race.abandonAnnouncedMs) return 'abandoned';
  if (nowMs < race.offMs) return 'scheduled';
  if (nowMs < race.offMs + RUNNING_MS) return 'off';
  return 'result';
}

function renderRace(race, meeting, nowMs, { full }) {
  const status = raceStatus(race, nowMs);
  const active = activeAt(race, nowMs);
  const base = {
    id: race.id,
    time: race.time,
    off: new Date(race.offMs).toISOString(),
    name: race.name,
    distance: race.distance,
    class: race.class,
    type: race.kind,
    handicap: race.handicap,
    status,
    runners: active.length,
    nonRunners: race.runners.length - active.length,
    ew: status === 'abandoned' ? null : ewTerms(race, active.length),
    note: status === 'abandoned' ? meeting.abandonReason : '',
  };

  let fav = null, order = null, prices = null;
  if (status !== 'abandoned') {
    prices = pricesAt(race, nowMs);
    for (const x of active) {
      const p = prices.get(x.number);
      if (!fav || p < fav.odds) fav = { name: x.name, odds: p };
    }
    if (status === 'result') order = finishOrder(race);
  }
  base.favourite = fav;
  if (order) base.winner = { name: order[0].name, sp: prices.get(order[0].number) };

  if (!full) return base;

  const before = status === 'scheduled' ? pricesAt(race, nowMs - COMPARE_TICKS * PRICE_TICK_MS) : null;
  const rows = race.runners.map((x) => {
    const isOut = !active.includes(x);
    const odds = isOut || !prices ? null : prices.get(x.number);
    let move = 'flat';
    if (before && odds != null) {
      const prev = before.get(x.number);
      if (prev != null) move = prev > odds ? 'in' : prev < odds ? 'out' : 'flat';
    }
    const position = order ? order.indexOf(x) + 1 || null : null;
    return {
      number: x.number, name: x.name, jockey: x.jockey, trainer: x.trainer, age: x.age, form: x.form,
      status: isOut ? 'non-runner' : 'runner',
      odds, move,
      prev: before && odds != null ? before.get(x.number) ?? null : null,
      position: position || null,
    };
  });
  rows.sort((a, b) => (a.status === b.status ? a.number - b.number : a.status === 'runner' ? -1 : 1));
  return {
    ...base,
    course: meeting.course, country: meeting.country, going: meeting.going, surface: meeting.surface,
    runnerList: rows,
    result: order ? order.slice(0, 4).map((x, i) => ({ position: i + 1, number: x.number, name: x.name, sp: prices.get(x.number) })) : null,
  };
}

export const fakeProvider = {
  name: 'demo',
  demo: true,

  /** Every meeting on `date` with its races (no runners): what the day's list shows. */
  async getDay(date, nowMs = Date.now()) {
    const day = buildDay(date);
    return {
      date,
      meetings: day.meetings.map((m) => {
        const races = m.races.map((rc) => renderRace(rc, m, nowMs, { full: false }));
        const gone = races.filter((x) => x.status === 'abandoned').length;
        return {
          id: m.id, course: m.course, country: m.country, going: m.going, surface: m.surface,
          status: gone === 0 ? 'ok' : gone === races.length ? 'abandoned' : 'partly',
          note: gone ? m.abandonReason : '',
          races,
        };
      }),
    };
  },

  /** One race in full: every runner with its price, move and (once run) finishing position. */
  async getRace(id, nowMs = Date.now()) {
    const date = String(id).split('~')[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const day = buildDay(date);
    for (const m of day.meetings) {
      const rc = m.races.find((x) => x.id === id);
      if (rc) return { date, ...renderRace(rc, m, nowMs, { full: true }) };
    }
    return null;
  },
};
