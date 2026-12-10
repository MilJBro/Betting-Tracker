import { readTips } from './tipReader.js';

// Realistic tipster posts and what a correct reading looks like. The owner can run these through the
// real AI reader from the Users page (see /api/admin/tip-selftest) to measure how accurate it is,
// instead of guessing. Each `bets` entry is checked in order.
//   sel: matches the selection (or event) text   odds: decimal (0 = none given)   units: the tipster's unit size
//   ew: each-way   type: bet type
export const TIP_CASES = [
  { name: 'single, decimal odds, 1u', text: 'Arsenal to win @ 2.1 1u', bets: [{ sel: /arsenal/i, odds: 2.1, units: 1, type: 'Single' }] },
  { name: 'handicap, "pts"', text: 'Man City -1.5 AH at 1.95, 2pts', bets: [{ sel: /man city/i, odds: 1.95, units: 2 }] },
  { name: 'goals line with units in brackets', text: 'Chelsea v Spurs: Over 2.5 goals @ 1.85 (1.5u)', bets: [{ sel: /over 2\.5/i, odds: 1.85, units: 1.5 }] },
  { name: 'fractional odds', text: 'Liverpool to win @ 5/4 1u', bets: [{ sel: /liverpool/i, odds: 2.25, units: 1 }] },
  { name: 'American odds', text: 'Lakers ML +150 1u', bets: [{ sel: /lakers/i, odds: 2.5, units: 1 }] },
  { name: 'evens', text: 'Sinner to win @ evens 3u', bets: [{ sel: /sinner/i, odds: 2, units: 3 }] },
  { name: 'each-way horse', text: 'Hyde Park Corner 3:30 Ascot 1pt e/w @ 8/1 (1/4 odds, 3 places)', bets: [{ sel: /hyde park/i, odds: 9, units: 1, ew: true }] },
  { name: 'each-way, "each way" spelt out', text: 'Constitution Hill 2:15 Cheltenham 0.5u each way @ 5/2', bets: [{ sel: /constitution/i, odds: 3.5, units: 0.5, ew: true }] },
  { name: 'no odds given', text: 'Haaland anytime scorer 1u', bets: [{ sel: /haaland/i, odds: 0, units: 1 }] },
  { name: 'double', text: 'Double: Arsenal to win & Chelsea to win @ 3.6 1u', bets: [{ sel: /arsenal/i, odds: 3.6, units: 1, type: 'Double' }] },
  { name: 'treble', text: 'Treble: Arsenal, Chelsea and Spurs all to win @ 7.2, 0.5u', bets: [{ sel: /arsenal/i, odds: 7.2, units: 0.5, type: 'Treble' }] },
  { name: 'bet builder (one game)', text: 'Arsenal v Chelsea bet builder: Saka to score + Arsenal win + over 2.5 goals @ 6.5 1u', bets: [{ sel: /saka/i, odds: 6.5, units: 1, type: 'Bet builder' }] },
  { name: 'three bets, three unit sizes', text: 'Haaland to score 1.5u\nHaaland to score a brace 0.25u\nHaaland hat trick 0.1u', bets: [{ sel: /score/i, units: 1.5 }, { sel: /brace/i, units: 0.25 }, { sel: /hat.?trick/i, units: 0.1 }] },
  { name: 'two singles in one post', text: 'Arsenal to win 2.1 1u\nChelsea to win 1.9 1u', bets: [{ sel: /arsenal/i, odds: 2.1, units: 1 }, { sel: /chelsea/i, odds: 1.9, units: 1 }] },
  { name: 'two singles, tennis', text: 'Sinner to win 1.45 3u. Alcaraz to win 1.6 2u', bets: [{ sel: /sinner/i, odds: 1.45, units: 3 }, { sel: /alcaraz/i, odds: 1.6, units: 2 }] },
  { name: '"units" spelt out', text: 'STAKE 2 units on Over 9.5 corners at 1.85', bets: [{ sel: /9\.5/i, odds: 1.85, units: 2 }] },
  { name: 'money stake, no units', text: 'Arsenal to win @ 2.1 (£20 stake)', bets: [{ sel: /arsenal/i, odds: 2.1, units: 0 }] },
  { name: 'basketball spread', text: 'NBA: Celtics -4.5 @ 1.91 1u', bets: [{ sel: /celtics/i, odds: 1.91, units: 1 }] },
  { name: 'darts', text: 'Darts: Littler over 5.5 180s @ 1.85 0.5u', bets: [{ sel: /littler/i, odds: 1.85, units: 0.5 }] },
  { name: 'long accumulator', text: 'Five-fold: Arsenal, Chelsea, Spurs, Villa and Newcastle all to win @ 25.0 1u', bets: [{ sel: /arsenal/i, odds: 25, units: 1, type: 'Accumulator' }] },
  { name: 'winnings boost', text: 'Haaland anytime goalscorer 2/1 +25% winnings boost 1u', bets: [{ sel: /haaland/i, odds: 3, units: 1, boost: 0.25 }] },
  { name: 'price boost is not a winnings boost', text: 'Saka anytime boosted to 4/1 (was 3/1) 1u', bets: [{ sel: /saka/i, odds: 5, units: 1, boost: 0 }] },
  { name: 'each-way marked just "EW"', text: 'Mieux Qu’Avant 12:44 Moulins 5/1 EW 1u', bets: [{ sel: /mieux/i, odds: 6, units: 1, ew: true }] },
  { name: 'racing card, no stakes', text: 'Chantilly\n10:42 - Reach The Sky 6/5\n11:17 - Namaari 9/4\n11:52 - Fashion City 3/1\n\nMoulins\n12:44 - Mieux Qu’Avant 5/1 EW\n13:19 - Etonnant 4/1', bets: [{ sel: /reach the sky/i, odds: 2.2, units: 0 }, { sel: /namaari/i, odds: 3.25, units: 0 }, { sel: /fashion city/i, odds: 4, units: 0 }, { sel: /mieux/i, odds: 6, units: 0, ew: true }, { sel: /etonnant/i, odds: 5, units: 0 }] },
  { name: 'a result, not a tip', text: 'WINNER ✅ Arsenal won @ 2.1, +1.1u 🔥 another one in the bag', none: true, skipped: 'result' },
  { name: 'chat, not a tip', text: 'Good morning lads, big day of football today! Lots of games to look at.', none: true },
  { name: 'system bet', text: 'Lucky 15: Arsenal, Chelsea, Spurs, Villa — £1 per bet', none: true, skipped: 'system' },
  { name: 'lay bet', text: 'Lay Man Utd on Betfair at 3.4 for 1u', none: true, skipped: 'lay' },
];

const close = (a, b) => (b === 0 ? !(a > 1) : Math.abs(a - b) / b <= 0.01);

// Compare one reading with what was expected. Returns a list of problems (empty = correct).
export function checkCase(c, got) {
  const problems = [];
  if (c.none) {
    if (got.bets.length) problems.push(`should not add anything, but read: ${got.bets.map((b) => b.selection).join(' | ')}`);
    if (c.skipped && !got.skipped.some((s) => s.reason === c.skipped)) problems.push(`should be set aside as "${c.skipped}"`);
    return problems;
  }
  if (got.bets.length !== c.bets.length) {
    problems.push(`expected ${c.bets.length} bet(s), read ${got.bets.length}`);
    return problems;
  }
  c.bets.forEach((e, i) => {
    const b = got.bets[i];
    const tag = c.bets.length > 1 ? `bet ${i + 1}: ` : '';
    if (e.sel && !e.sel.test(`${b.selection} ${b.event || ''}`)) problems.push(`${tag}selection was "${b.selection}"`);
    if (e.odds != null && !close(b.odds, e.odds)) problems.push(`${tag}odds were ${b.odds}, expected ${e.odds || 'none'}`);
    if (e.units != null && Math.abs((b.stake_units || 0) - e.units) > 1e-9) problems.push(`${tag}units were ${b.stake_units || 0}, expected ${e.units}`);
    if (e.ew && !b.each_way) problems.push(`${tag}should be each-way`);
    if (!e.ew && b.each_way) problems.push(`${tag}should not be each-way`);
    if (e.boost != null && Math.abs((b.boost || 0) - e.boost) > 1e-9) problems.push(`${tag}boost was ${Math.round((b.boost || 0) * 100)}%, expected ${Math.round(e.boost * 100)}%`);
    if (e.type && b.bet_type !== e.type) problems.push(`${tag}type was ${b.bet_type || 'none'}, expected ${e.type}`);
  });
  return problems;
}

// Run cases through the real reader, a few at a time. Defaults to the fixed set; the owner can pass
// generated samples (see tipGenerator.js) instead.
export async function runTipSelfTest({ reader = readTips, concurrency = 4, cases = TIP_CASES } = {}) {
  const results = new Array(cases.length);
  let next = 0;
  async function worker() {
    while (next < cases.length) {
      const i = next++;
      const c = cases[i];
      try {
        const got = await reader({ text: c.text, source: 'selftest' });
        results[i] = { name: c.name, text: c.text, problems: checkCase(c, got), read: got.bets.map((b) => `${b.selection} @ ${b.odds || '–'} · ${b.stake_units || 0}u${b.each_way ? ' e/w' : ''}${b.boost > 0 ? ` · +${Math.round(b.boost * 100)}% boost` : ''}`) };
      } catch (e) {
        results[i] = { name: c.name, text: c.text, problems: [`reader failed: ${e.message}`], read: [] };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, cases.length) }, worker));
  const failures = results.filter((r) => r.problems.length);
  return { total: results.length, passed: results.length - failures.length, failures, results };
}
