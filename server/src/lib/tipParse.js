import { multiTypeFor, isMultiEventType } from './betTypes.js';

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

// Like parseRaceCard, and also says whether the WHOLE post is a racing card (every line is a runner line or a
// course heading), in which case the lines are the answer and nothing else needs to be asked of the AI.
export function readRaceCard(text) {
  const bets = [];
  let course = '';
  let other = 0;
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
      if (!runnersIn(m[3]).length) other++;
      continue;
    }
    const c = line.match(COURSE_LINE);
    // A course heading is a short, capitalised name on its own ("Pau", "Market Rasen"), not a sentence.
    const name = c ? c[1].trim() : '';
    if (c && name.split(/\s+/).length <= 4 && /^\p{Lu}/u.test(name) && !/[!?]/.test(line)) course = name; else other++;
  }
  return { bets, pure: bets.length > 0 && other === 0 };
}
export const parseRaceCard = (text) => readRaceCard(text).bets;

// Anything the post marks each-way ("EW", "E/W", "each way") is each-way, whether or not the AI noticed.
// The marker is matched to its bet by the line it's on; a post with one bet and a marker anywhere is that bet.
// Each-way only applies to a single selection (a horse, a golfer), never an accumulator or builder.
function applyEachWay(bets, text, textOnly = false) {
  const lines = String(text || '').split(/\r?\n/);
  const lc = lines.map((l) => l.toLowerCase());
  return bets.map((b) => {
    // Text-only post, and this runner's own line never says EW / each way / place: it isn't each-way, whatever the AI thought.
    if (textOnly && b.each_way && !b.ew_checked && (b.bet_type === 'Single' || !b.bet_type) && !(b.legs || []).length) {
      const sel0 = String(b.selection || '').toLowerCase().trim();
      let seg = lines.find((l) => sel0 && l.toLowerCase().includes(sel0));
      if (seg && seg.includes('&')) seg = seg.split(/\s*&\s*/).find((x) => x.toLowerCase().includes(sel0)) || seg;
      if (seg && !hasEachWay(seg) && !/\bplaces?\b|\beach\b/i.test(seg)) {
        const { each_way, ew_fraction, ew_places, ...rest } = b;
        return rest;
      }
    }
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

// Fractions written in the post ("7/2", "15/8"), leaving out each-way place terms ("1/5 odds") and dates.
function fractionTokens(text) {
  const cleaned = String(text || '').replace(/\b\d+\s*\/\s*\d+\s*(?:the\s+)?(?:odds|places?|a\s+place)\b/gi, ' ');
  const out = [];
  for (const m of cleaned.matchAll(/(?<![\d./])(\d{1,3})\s*\/\s*(\d{1,3})(?![\d/])/g)) {
    const a = Number(m[1]), b = Number(m[2]);
    if (b > 0) out.push({ plain: a / b, decimal: Math.round((a / b + 1) * 1000) / 1000 });
  }
  return out;
}
// The AI sometimes forgets the +1 turning a fraction into decimal odds (7/2 is 4.5, not 3.5). If a bet's price is
// exactly a fraction written in the post, it is the fraction's decimal value that was meant.
function fixFractionOdds(bets, text) {
  const lines = String(text || '').split(/\r?\n/);
  const norm = (x) => String(x || '').toLowerCase().replace(/[’']/g, "'");
  const lc = lines.map(norm);
  return bets.map((b) => {
    if (!(b.odds > 0)) return b;
    // Only the fractions on this bet's own line count (another runner's 4/1 must not "fix" this runner's 4.0).
    const sel = norm(b.selection).trim();
    let scope = '';
    const i = sel ? lc.findIndex((l) => l.includes(sel)) : -1;
    if (i >= 0) {
      scope = lines[i];
      // Several runners joined by "&" on one line: just this runner's part.
      if (scope.includes('&')) scope = scope.split(/\s*&\s*/).find((x) => norm(x).includes(sel)) || scope;
    } else if (bets.length === 1) scope = String(text || '');
    const fr = fractionTokens(scope);
    const hit = fr.find((f) => Math.abs(b.odds - f.plain) <= 0.006 * Math.max(1, f.plain) && Math.abs(b.odds - f.decimal) > 0.01);
    return hit ? { ...b, odds: hit.decimal } : b;
  });
}

// A percentage WINNINGS boost written in a line: "25% boost", "50% winnings boost", "profit boost 30%", "+20% WB",
// "acca boost 40%". A price boost ("boosted to 5/1", "25% odds boost") is already in the odds and isn't one.
const BOOST_RES = [
  /(?<![\w.])\+?(\d{1,3}(?:\.\d+)?)\s*%\s*(?:(?:winnings?|profit|acca|accumulator|bet\s*builder|bb)\s*)?(?:boost(?:ed)?|wb)\b/i,
  /\b(?:winnings?|profit|acca|accumulator)\s*boost(?:ed)?\s*(?:of|by|at|to|:|-|–)?\s*\+?(\d{1,3}(?:\.\d+)?)\s*%/i,
  /\b(?:wb|boost)\s*[:\-–]?\s*\+(\d{1,3}(?:\.\d+)?)\s*%/i,
  /\bwb\s*[:\-–]?\s*(\d{1,3}(?:\.\d+)?)\s*%/i,
];
export function boostPercentIn(line) {
  const t = String(line || '');
  for (const re of BOOST_RES) {
    const m = t.match(re);
    if (m) { const n = Number(m[1]); if (n > 0 && n <= 300) return n; }
  }
  return 0;
}

// The line of the post a bet came from: by its whole selection, else by its first leg, else its first two words.
function lineOfBet(b, lines) {
  const norm = (x) => String(x || '').toLowerCase().replace(/[’']/g, "'");
  const lc = lines.map(norm);
  const sel = norm(b.selection).trim();
  const tries = [sel, norm((b.legs?.[0] || {}).selection).trim(), norm(sel.split(/\s+\/\s+|\s+\+\s+/)[0]).trim(), sel.split(/\s+/).slice(0, 2).join(' ')];
  for (const t of tries) {
    if (t && t.length >= 4) { const i = lc.findIndex((l) => l.includes(t)); if (i >= 0) return lines[i]; }
  }
  return '';
}

// "Double", "Treble", "Fourfold", "Acca" say what the bet is. A bet builder is selections from ONE match, so a
// bet the tipster calls a double across two teams is an accumulator, whatever the AI labelled it.
const ACCA_WORD = /\b(?:double|treble|(?:four|five|six|seven|eight)[\s-]?fold|\d+[\s-]?fold|acca|accumulator|multiple)\b/i;
const BUILDER_WORD = /bet\s*builder|\bBB\b|\bSGM\b|same[\s-]game|build(?:er)?\b/i;
// A "pick" that is only the match itself ("Bournemouth v Aston Villa") means the reader took a slip's match title for the
// selection and lost the real picks (a bet builder's selections are listed under the title).
const norm2 = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
export function selectionIsJustMatch(b) {
  if ((b.legs || []).length >= 2) return false;
  const sel = String(b.selection || '').trim();
  if (!sel) return false;
  if (b.event && norm2(sel) === norm2(b.event)) return true;
  return /^[\p{L}][\p{L}.'’ -]{1,30}\s(?:v|vs\.?)\s[\p{L}][\p{L}.'’ -]{1,30}$/u.test(sel);
}

function fixBetType(bets, text) {
  const lines = String(text || '').split(/\r?\n/);
  return bets.map((b) => {
    let out = b;
    // The post says "Bet Builder" and the only thing read is the match: it is a bet builder whose selections are in the picture.
    if ((!b.bet_type || b.bet_type === 'Single') && selectionIsJustMatch(b) && bets.length === 1 && BUILDER_WORD.test(String(text || ''))) {
      out = { ...b, bet_type: 'Bet builder', event: b.event || b.selection };
    }
    if (b.bet_type === 'Bet builder') {
      const line = lineOfBet(b, lines) || (bets.length === 1 ? String(text || '') : '');
      const w = line.match(ACCA_WORD);
      if (w && !BUILDER_WORD.test(line)) {
        const word = w[0].toLowerCase();
        const n = (b.legs || []).length;
        const type = n >= 2 ? multiTypeFor(n) : word === 'double' ? 'Double' : word === 'treble' ? 'Treble' : 'Accumulator';
        out = { ...b, bet_type: type, event: '' };
      }
    }
    // Double, Treble or Accumulator follows from how many selections the bet has.
    if (isMultiEventType(out.bet_type) && (out.legs || []).length >= 2) out = { ...out, bet_type: multiTypeFor(out.legs.length) };
    return out;
  });
}

// Give each bet the winnings boost written on its own line, or the one every bet in the post shares ("all with 25% boost").
function applyBoost(bets, text) {
  const lines = String(text || '').split(/\r?\n/);
  // A boost line that says it covers everything ("all", "every", "each") applies to bets that have none of their own.
  const shared = lines.map((l) => (/\b(?:all|every|each|both)\b/i.test(l) ? boostPercentIn(l) : 0)).find((n) => n > 0) || 0;
  return bets.map((b) => {
    let line = lineOfBet(b, lines) || (bets.length === 1 ? String(text || '') : '');
    if (line.includes('&')) {
      const sel = String(b.selection || '').toLowerCase();
      line = line.split(/\s*&\s*/).find((x) => sel && x.toLowerCase().includes(sel.split(/\s+/).slice(0, 2).join(' '))) || line;
    }
    let own = boostPercentIn(line);
    if (!(own > 0) && line) {
      // "Haaland anytime 2/1" with "+25% winnings boost" on the line after it: that boost belongs to this bet.
      const at = lines.indexOf(line);
      const next = at >= 0 ? lines.slice(at + 1).find((l) => l.trim()) : '';
      if (next && !bets.some((o) => o !== b && o.selection && next.toLowerCase().includes(String(o.selection).toLowerCase()))) own = boostPercentIn(next);
    }
    // The only bet in the post: a boost stated anywhere in it (a heading, a separate line) is its boost.
    if (!(own > 0) && bets.length === 1) own = boostPercentIn(String(text || ''));
    if (own > 0) return { ...b, boost: Math.min(3, own / 100) };
    if (!(b.boost > 0) && shared > 0) return { ...b, boost: Math.min(3, shared / 100) };
    return b;
  });
}

export function reconcile(rawBets, text, { textOnly = false } = {}) {
  const units = unitTokens(text);
  const bets = applyBoost(applyEachWay(fixFractionOdds(fixBetType(splitBundled(rawBets, units), text), text), text, textOnly), text);
  const n = bets.length;
  const prices = oddsTokens(text);
  let ambiguous = false;

  const out = bets.map((b) => ({ ...b }));
  // Only the match was read, not what was backed: add it, but say a person should check it.
  if (out.some(selectionIsJustMatch)) ambiguous = true;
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
      // A tipster often quotes the boosted price ("@ 3.40 boosted") while the slip shows the base price plus the boost
      // (2.60 with 50%): that is the same bet, and swapping in the quoted price would count the boost twice.
      const boosted = b.odds > 1 && b.boost > 0 ? 1 + (b.odds - 1) * (1 + b.boost) : 0;
      if (boosted && Math.abs(boosted - prices[i]) / prices[i] < 0.02) return;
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
