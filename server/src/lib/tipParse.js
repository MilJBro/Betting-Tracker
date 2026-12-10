// Plain-text cross-checks for what the AI read from a tipster's post. The AI is good but not perfect at
// the small numbers (a unit size, a price), and a wrong number here becomes a wrong bet. So the obvious,
// unambiguous cases are read directly from the text as well, and used to fill gaps or correct mistakes.

// "1.5u", "2 pts", "0.5 units", "1 point" -> the numbers, in the order written.
const UNIT_RE = /(?<![\w.])(\d+(?:\.\d+)?)\s*(?:u|units?|pts?|points?)(?![a-z])/gi;
export function unitTokens(text) {
  const out = [];
  for (const m of String(text || '').matchAll(UNIT_RE)) {
    const n = Number(m[1]);
    if (n > 0 && n <= 100) out.push(n);
  }
  return out;
}

// A price in any common format -> decimal odds (0 if it isn't one).
export function toDecimalOdds(t) {
  const s = String(t || '').trim().toLowerCase();
  if (/^(evens?|evs|ev)$/.test(s)) return 2;
  let m = s.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (m && Number(m[2]) > 0) return Math.round((Number(m[1]) / Number(m[2]) + 1) * 1000) / 1000;
  m = s.match(/^[+-]\d{3,}$/);
  if (m) { const a = Number(s); return Math.round((a > 0 ? 1 + a / 100 : 1 + 100 / -a) * 1000) / 1000; }
  m = s.match(/^\d+(?:\.\d+)?$/);
  return m && Number(s) > 1 ? Number(s) : 0;
}

// Prices that are clearly marked as prices: "@ 2.5", "@5/2", "at 2.1", "odds 1.95", "1.95 odds", "evens".
// Bare numbers are never guessed at: "Over 2.5 goals" is a selection, not a price.
const MARKED = /(?:@|\bat\b|\bodds\b[:\s]*|\bprice\b[:\s]*)\s*(\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?|evens?|evs|[+-]\d{3,})(?![\w.%])|(\d+(?:\.\d+)?)\s*odds\b/gi;
export function oddsTokens(text) {
  const out = [];
  // Each-way terms look like prices but aren't: "(1/4 odds, 3 places)" is the place fraction.
  const cleaned = String(text || '').replace(/\b\d+\s*\/\s*\d+\s*(?:the\s+)?(?:odds|places?|a\s+place)\b/gi, ' ');
  for (const m of cleaned.matchAll(MARKED)) {
    const o = toDecimalOdds(m[1] || m[2]);
    if (o > 1) out.push(o);
  }
  return out;
}

// A racing card posted as text: a course on a line of its own, then one runner per line with a race
// time and a price ("11:17 - Namaari 9/4", "12:44 - Mieux Qu'Avant 5/1 EW"). Every such line is its own
// single bet. Read straight from the text so a list like this is never lost to the AI calling it "no bet".
const COURSE_LINE = /^[^\p{L}\d]*(\p{L}[\p{L} '’.-]{2,30}?)[^\p{L}\d]*$/u;

// "EW", "E/W", "(EW)", "each way" / "each-way" as a word of its own, wherever it sits on the line.
const EW_WORD = /(?<![\p{L}\d])(?:e\/?w|each[\s-]?way)(?![\p{L}\d])/iu;
const EW_WORD_G = new RegExp(EW_WORD.source, 'giu');
export const hasEachWay = (line) => EW_WORD.test(String(line || ''));
// Place terms written on the same line: "1/4 odds", "1/5 the odds", "3 places".
function ewTerms(line) {
  const f = String(line || '').match(/(\d+\s*\/\s*\d+)\s*(?:the\s+)?odds/i);
  const pl = String(line || '').match(/(\d+)\s*places?\b/i);
  return { fraction: f ? f[1].replace(/\s+/g, '') : '', places: pl ? Number(pl[1]) : 0 };
}

// "11:17 - Namaari 9/4", or several runners in one race joined by "&": "10:45 - Ninja D’Aubrelle 4/1 & Katarakt 7/1 EW".
const RACE_HEAD = /^\s*(\d{1,2})[:.](\d{2})\s*[-–—:|]?\s*(.+)$/;
const RUNNER = /^(.+?)\s+(\d+\s*\/\s*\d+|evens?|evs|\d+\.\d+)(?:\s+(\S.*))?$/i;
function runnersIn(rest) {
  let parts = rest.split(/\s*&\s*/);
  // "and" can be part of a horse's name, so only split on it when every piece is a runner with a price.
  if (parts.length === 1) {
    const byAnd = rest.split(/\s+and\s+/i);
    if (byAnd.length > 1 && byAnd.every((x) => RUNNER.test(x.trim()))) parts = byAnd;
  }
  const out = [];
  for (const part of parts) {
    const m = part.trim().match(RUNNER);
    if (!m) continue;
    const odds = toDecimalOdds(m[2].replace(/\s+/g, ''));
    // The runner is whatever precedes the price, without any EW marker.
    const name = m[1].replace(EW_WORD_G, ' ').replace(/[()\[\]]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—:|,]+|[\s\-–—:|,]+$/g, '').trim();
    if (!(odds > 1) || name.length < 2 || /\d{2}[:.]\d{2}/.test(name)) continue;
    // An EW marker belongs to the runner whose price it follows ("A 4/1 & B 7/1 EW" is B each-way), or sits before its name.
    const ew = hasEachWay(m[1]) || hasEachWay(m[3] || '');
    out.push({ name, odds, ew, terms: ew ? ewTerms(part) : null });
  }
  return out;
}

export function parseRaceCard(text) {
  const bets = [];
  let course = '';
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = line.match(RACE_HEAD);
    if (m) {
      const time = `${m[1].padStart(2, '0')}:${m[2]}`;
      for (const r of runnersIn(m[3])) {
        bets.push({
          selection: r.name,
          event: course ? `${course} ${time}` : time,
          sport: 'Horse Racing',
          bet_type: 'Single',
          odds: r.odds,
          stake: 0,
          stake_units: 0,
          status: 'pending',
          legs: [],
          ew_checked: true, // each-way already worked out runner by runner: don't redo it per line
          ...(r.ew ? { each_way: true, ew_fraction: r.terms.fraction || '1/5', ew_places: r.terms.places || '' } : {}),
        });
      }
      continue;
    }
    const c = line.match(COURSE_LINE);
    if (c) course = c[1].trim();
  }
  return bets;
}

// Anything the post marks each-way ("EW", "E/W", "each way") is each-way, whether or not the AI noticed.
// The marker is matched to its bet by the line it's on; a post with one bet and a marker anywhere is that bet.
// Each-way only applies to a single selection (a horse, a golfer), never an accumulator or builder.
function applyEachWay(bets, text) {
  const lines = String(text || '').split(/\r?\n/);
  const lc = lines.map((l) => l.toLowerCase());
  return bets.map((b) => {
    if (b.each_way || b.ew_checked || (b.bet_type && b.bet_type !== 'Single') || (b.legs || []).length >= 2) return b;
    const sel = String(b.selection || '').toLowerCase().trim();
    let line = '';
    if (sel) {
      const i = lc.findIndex((l) => l.includes(sel));
      if (i >= 0) line = lines[i];
      else {
        // The AI may have tidied the name: match on its first couple of words instead.
        const head = sel.split(/\s+/).slice(0, 2).join(' ');
        const j = head.length >= 4 ? lc.findIndex((l) => l.includes(head)) : -1;
        if (j >= 0) line = lines[j];
      }
    }
    if (!line && bets.length === 1) line = String(text || '');
    // Several runners joined by "&" on one line: an EW marker belongs to the runner whose price it follows.
    if (line.includes('&') && sel) {
      const seg = line.split(/\s*&\s*/).find((x) => x.toLowerCase().includes(sel) || x.toLowerCase().includes(sel.split(/\s+/).slice(0, 2).join(' ')));
      if (seg) line = seg;
    }
    if (!hasEachWay(line)) return b;
    const t = ewTerms(line);
    return { ...b, each_way: true, ew_fraction: b.ew_fraction || t.fraction || '1/5', ew_places: b.ew_places || t.places || '' };
  });
}

// Fix up the AI's bets using the text. Returns { bets, ambiguous } where `ambiguous` means the post
// has unit sizes we can't confidently pair with the bets, so a person should look before it's added.
// If the post gives as many unit sizes as the one bet the AI found has selections, the tipster means
// separate bets (one per selection, each with its own unit size) even if the slip bundles them. Split them.
function splitBundled(bets, units) {
  if (bets.length !== 1 || units.length < 2) return bets;
  const b = bets[0];
  const legs = b.legs || [];
  if (legs.length !== units.length || b.unsupported || b.result) return bets;
  return legs.map((leg) => ({
    ...b,
    selection: leg.selection,
    bet_type: 'Single',
    odds: leg.odds > 1 ? leg.odds : 0,
    legs: [],
    payout: '',
    stake_units: 0,
  }));
}

export function reconcile(rawBets, text) {
  const units = unitTokens(text);
  const bets = applyEachWay(splitBundled(rawBets, units), text);
  const n = bets.length;
  const prices = oddsTokens(text);
  let ambiguous = false;

  const out = bets.map((b) => ({ ...b }));
  // Sanity: a stake of over 100 units or odds above 1000 is a misread, not a bet.
  for (const b of out) {
    if (b.stake_units > 100) b.stake_units = 0;
    if (b.odds > 1000 || b.odds < 0) b.odds = 0;
  }

  // Units: when the text has exactly one unit size per bet, that is the answer, in order.
  if (units.length === n && n > 0) {
    out.forEach((b, i) => { b.stake_units = units[i]; });
  } else if (units.length > 0) {
    // More or fewer unit sizes than bets: pair only what the AI already agrees with; otherwise flag it.
    const given = out.map((b) => b.stake_units).filter((u) => u > 0);
    const allKnown = given.length === n && given.every((u) => units.includes(u));
    // More bets than unit sizes (say four bets from a post with three sizes) means the split is wrong
    // somewhere, so a person checks it. An extra unit mention that every bet already agrees with is fine.
    if (n > units.length || !allKnown) ambiguous = true;
  }

  // Prices: one clearly marked price per bet, in order. Fill a gap, or correct a different reading.
  if (prices.length === n && n > 0) {
    out.forEach((b, i) => {
      if (!(b.odds > 1) || Math.abs(b.odds - prices[i]) / prices[i] > 0.01) {
        // Only override an accumulator/builder price if the AI had none: the marked price might be a leg.
        if (!(b.odds > 1) || (b.legs || []).length < 2) b.odds = prices[i];
      }
    });
  }

  // A sanity check on the pairing: tipsters usually stake LESS on longer prices. If a higher price has
  // been given a bigger unit size than a shorter one, the units may have gone to the wrong bets (or the
  // pictures were sent in a different order), so a person should look before it's added.
  let oddsOrder = false;
  const priced = out.filter((b) => b.odds > 1 && b.stake_units > 0);
  for (let i = 0; i < priced.length && !oddsOrder; i++) {
    for (let j = i + 1; j < priced.length; j++) {
      const a = priced[i], c = priced[j];
      if ((a.odds - c.odds) * (a.stake_units - c.stake_units) > 0) { oddsOrder = true; break; }
    }
  }
  return { bets: out, ambiguous, oddsOrder };
}

// A post that is about a bet already settled ("WINNER ✅", "+1.1u", "smashed it") rather than a new tip.
// Only used when the reader found no bet to add, to say the right thing back.
const RESULT_RE = /✅|❌|\b(?:winner|winners|won|lost|loser|landed|smashed|cashed|cashout|green day|profit)\b|[+-]\d+(?:\.\d+)?\s*(?:u|units?|pts?|points?)\b/i;
export const looksLikeResult = (text) => RESULT_RE.test(String(text || ''));
