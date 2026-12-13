// The maths behind the free calculators page. Pure functions, no screen code, so they're easy to test.
import { formatOdds } from './format.js';
import { ewReturns } from './settle.js';

const r2 = (n) => Math.round(n * 100) / 100;

/** Read odds however a person types them: 5/2, 2.5, +150, -200, evens. Returns decimal odds, or 0 if it isn't odds. */
export function parseAnyOdds(input) {
  const s = String(input == null ? '' : input).trim().toLowerCase();
  if (!s) return 0;
  if (s === 'evens' || s === 'evs' || s === 'even') return 2;
  const frac = s.match(/^(\d+(?:\.\d+)?)\s*[/-]\s*(\d+(?:\.\d+)?)$/);
  if (frac) { const den = Number(frac[2]); return den > 0 ? 1 + Number(frac[1]) / den : 0; }
  if (/^[+-]\d+(\.\d+)?$/.test(s)) {
    const a = Number(s);
    if (Math.abs(a) < 100) return 0; // American odds are always 100 or more either way
    return a > 0 ? 1 + a / 100 : 1 + 100 / Math.abs(a);
  }
  if (/^\d+(\.\d+)?$/.test(s)) { const d = Number(s); return d > 1 ? d : 0; }
  return 0;
}

export function allFormats(decimal) {
  if (!(decimal > 1)) return null;
  return {
    decimal: decimal.toFixed(2),
    fractional: formatOdds(decimal, 'fractional'),
    american: formatOdds(decimal, 'american'),
    implied: r2((1 / decimal) * 100),
  };
}

/** A single bet. `boost` is a winnings boost as a fraction (0.3 = 30%). A free bet doesn't return its stake. */
export function singleBet({ stake, odds, boost = 0, freeBet = false }) {
  if (!(stake > 0) || !(odds > 1)) return null;
  const rawProfit = stake * (odds - 1);
  const profit = rawProfit * (1 + (boost || 0));
  const ret = freeBet ? profit : stake + profit;
  return { profit: r2(profit), return: r2(ret), stake: r2(stake), cost: freeBet ? 0 : r2(stake) };
}

/** Each-way: stake per part (win and place), the place fraction, and an optional winnings boost. */
export function eachWay({ stake, odds, fraction = '1/5', boost = 0 }) {
  if (!(stake > 0) || !(odds > 1)) return null;
  const r = ewReturns(stake, odds, fraction, boost);
  return { outlay: r.outlay, win: r.win, place: r.place, lose: 0, winProfit: r2(r.win - r.outlay), placeProfit: r2(r.place - r.outlay), loseProfit: -r.outlay };
}

/** Accumulator. Each leg is { odds, result: 'win' | 'void' | 'lose' }. A void leg counts as odds of 1. */
export function accumulator({ legs, stake, boost = 0 }) {
  const live = legs.filter((l) => l.odds > 1);
  if (!(stake > 0) || live.length < 2) return null;
  const allWin = live.reduce((p, l) => p * l.odds, 1);
  const counted = live.reduce((p, l) => p * (l.result === 'void' ? 1 : l.odds), 1);
  const anyLost = live.some((l) => l.result === 'lose');
  const profitIfAllWin = stake * (allWin - 1) * (1 + (boost || 0));
  const profitNow = anyLost ? -stake : stake * (counted - 1) * (1 + (boost || 0));
  return {
    legs: live.length,
    combined: Math.round(allWin * 100) / 100,
    returnIfAllWin: r2(stake + profitIfAllWin),
    profitIfAllWin: r2(profitIfAllWin),
    current: { return: r2(anyLost ? 0 : stake + profitNow), profit: r2(profitNow), odds: anyLost ? 0 : Math.round(counted * 100) / 100 },
  };
}

/** Lock in a result after backing something: bet the other side to win the same either way.
 *  Back at `backOdds` for `backStake`; the other side is available at `otherOdds`, either as a normal bet
 *  (mode 'back') or on an exchange where you lay it, paying `commission` (0.02 = 2%) on lay winnings. */
export function hedge({ backStake, backOdds, otherOdds, mode = 'back', commission = 0 }) {
  if (!(backStake > 0) || !(backOdds > 1) || !(otherOdds > 1)) return null;
  const c = Math.min(Math.max(commission || 0, 0), 0.99);
  if (mode === 'lay') {
    const lay = (backStake * backOdds) / (otherOdds - c);
    const liability = lay * (otherOdds - 1);
    const profit = lay * (1 - c) - backStake;
    return { mode, hedgeStake: r2(lay), liability: r2(liability), profitEither: r2(profit), ifBackWins: r2(backStake * (backOdds - 1) - liability), ifOtherWins: r2(lay * (1 - c) - backStake) };
  }
  const other = (backStake * backOdds) / otherOdds;
  const profit = backStake * backOdds - backStake - other;
  return { mode, hedgeStake: r2(other), profitEither: r2(profit), totalOutlay: r2(backStake + other), ifBackWins: r2(backStake * (backOdds - 1) - other), ifOtherWins: r2(other * (otherOdds - 1) - backStake) };
}
