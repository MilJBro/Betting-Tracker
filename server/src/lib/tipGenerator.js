// Builds sample tipster posts on demand for the owner's "Check the Telegram tip reader", so a run can be
// aimed at something specific: "20 horse tips, each one laid out differently", or "26 football bets
// mixing singles, accumulators and bet builders". Every sample comes with what a correct reading looks
// like (the same shape as TIP_CASES), so it is checked exactly like the fixed set. The same seed gives
// the same samples, so a failure can be re-run after a fix.
import { toDecimalOdds } from './tipParse.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
const shuffle = (r, a) => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (s) => new RegExp(esc(s).replace(/[’']/g, "['’]"), 'i'); // the AI may straighten curly apostrophes
const r2 = (n) => Math.round(n * 100) / 100;

const FRACS = ['6/4', '11/4', '5/1', '7/2', '9/2', '10/1', '13/2', '2/1', '9/4', '15/8', '4/1', '8/1', '3/1', '11/2'];
const DECS = [1.5, 1.85, 1.91, 2.1, 2.4, 2.75, 3.2, 4.0, 5.5, 6.5, 8.0, 11.0];
const UNITS = [0.1, 0.25, 0.5, 1, 1.5, 2, 3];
const unitText = (r, u) => pick(r, [`${u}u`, `${u}u`, `(${u}u)`, `${u} units`, `${u}pts`, `Stake: ${u}u`, `${u} pt`].map((t) => (u === 1 ? t.replace('units', 'unit').replace('pts', 'pt') : t)));
const dec = (f) => toDecimalOdds(f);

const HORSES = ['Reach The Sky', 'Namaari', 'Fashion City', 'Mieux Qu’Avant', 'Etonnant', 'Ninja D’Aubrelle', 'Katarakt', 'Alhena', 'Kandy Park', 'Mogambo',
  'Hyde Park Corner', 'Constitution Hill', 'Sea Wind', 'Lucky Strike', 'Midnight Runner', 'Golden Hour', 'Silver Lining', 'Storm Chaser', 'Desert Rose',
  'Thunder Road', 'Velvet Glove', 'Iron Duke', 'Blue Moon', 'Captain Cook', 'Dancing Shadow', 'Emerald Isle', 'Frosty Morning', 'Grand Tour', 'Night Owl', 'Royal Flush',
  'Copper Beech', 'Wild Atlantic', 'Highland Fling', 'Quiet Storm', 'Saffron Gold', 'Tiger Lily', 'Urban Legend', 'Victory Lap', 'Winter Sun', 'Zephyr'];
const COURSES = ['Ascot', 'Cheltenham', 'Chantilly', 'Pau', 'Moulins', 'Kempton', 'Newmarket', 'Haydock', 'Doncaster', 'Naas', 'Longchamp', 'Auteuil', 'Wolverhampton', 'Sandown', 'Lingfield'];
const TEAMS = [['Arsenal', 'Chelsea'], ['Liverpool', 'Man City'], ['Tottenham', 'Newcastle'], ['Barcelona', 'Celta Vigo'], ['Real Madrid', 'Sevilla'], ['Bayern', 'Dortmund'],
  ['Juventus', 'Inter'], ['PSG', 'Marseille'], ['Aston Villa', 'Everton'], ['Brighton', 'West Ham'], ['Ajax', 'FC Utrecht'], ['Celtic', 'Rangers']];
const PLAYERS = ['Haaland', 'Saka', 'Salah', 'Kane', 'Palmer', 'Vinicius', 'Lewandowski', 'Mbappe', 'Isak', 'Watkins', 'Foden', 'Son'];

function timeStr(r) { return `${String(10 + Math.floor(r() * 8)).padStart(2, '0')}:${pick(r, ['05', '20', '35', '50', '15', '40'])}`; }

// ---- horse racing ----------------------------------------------------------------------------
// Each template returns { name, text, bets | none }, taking a rng and the next unused horse names.
const horse = {
  single: [
    (r, h) => { const [p, d] = [pick(r, FRACS), 0]; const u = pick(r, UNITS); return { name: 'horse: time, course, name, price, units', text: `${timeStr(r)} ${pick(r, COURSES)} - ${h[0]} ${p} ${unitText(r, u)}`, bets: [{ sel: word(h[0]), odds: dec(p), units: u, type: 'Single' }] }; },
    (r, h) => { const d = pick(r, DECS); const u = pick(r, UNITS); return { name: 'horse: decimal price after @', text: `${h[0]} @ ${d} ${unitText(r, u)}`, bets: [{ sel: word(h[0]), odds: d, units: u }] }; },
    (r, h) => { const p = pick(r, FRACS); const u = pick(r, UNITS); return { name: 'horse: NAP style with emoji', text: `🏇 NAP: ${h[0]} (${timeStr(r)} ${pick(r, COURSES)}) ${p} ${unitText(r, u)}`, bets: [{ sel: word(h[0]), odds: dec(p), units: u }] }; },
    (r, h) => { const u = pick(r, UNITS); return { name: 'horse: SP, no price', text: `${h[0]} ${timeStr(r)} ${pick(r, COURSES)} SP ${unitText(r, u)}`, bets: [{ sel: word(h[0]), odds: 0, units: u }] }; },
    (r, h) => { const p = pick(r, FRACS); return { name: 'horse: no units given', text: `Tip: ${h[0]} ${p} at ${pick(r, COURSES)} ${timeStr(r)}`, bets: [{ sel: word(h[0]), odds: dec(p), units: 0 }] }; },
  ],
  ew: [
    (r, h) => { const p = pick(r, FRACS); const u = pick(r, UNITS); const fr = pick(r, ['1/4', '1/5']); const pl = pick(r, [3, 4, 5]); return { name: 'horse: EW with place terms', text: `${h[0]} ${timeStr(r)} ${pick(r, COURSES)} ${p} ${pick(r, ['EW', 'E/W', 'each way'])} (${fr} odds, ${pl} places) ${unitText(r, u)}`, bets: [{ sel: word(h[0]), odds: dec(p), units: u, ew: true }] }; },
    (r, h) => { const p = pick(r, FRACS); const u = pick(r, UNITS); return { name: 'horse: just "EW" after the price', text: `${timeStr(r)} - ${h[0]} ${p} EW ${unitText(r, u)}`, bets: [{ sel: word(h[0]), odds: dec(p), units: u, ew: true }] }; },
    (r, h) => { const p = pick(r, FRACS); const u = pick(r, UNITS); return { name: 'horse: (EW) in brackets before the price', text: `${h[0]} (EW) ${p} ${unitText(r, u)}`, bets: [{ sel: word(h[0]), odds: dec(p), units: u, ew: true }] }; },
    (r, h) => { const p = pick(r, FRACS), q = pick(r, FRACS); const u1 = pick(r, UNITS), u2 = pick(r, UNITS); return { name: 'horse: two lines, only the second each-way', text: `${h[0]} ${p} ${unitText(r, u1)}\n${h[1]} ${q} EW ${unitText(r, u2)}`, bets: [{ sel: word(h[0]), odds: dec(p), units: u1 }, { sel: word(h[1]), odds: dec(q), units: u2, ew: true }] }; },
  ],
  card: [
    (r, h) => { // a racing list with no stakes, some EW
      const course = pick(r, COURSES); const n = 2 + Math.floor(r() * 5); const bets = []; const lines = [course];
      for (let i = 0; i < n; i++) { const p = pick(r, FRACS); const ew = r() < 0.3; const t = `${String(11 + i).padStart(2, '0')}:${pick(r, ['07', '32', '55'])}`; lines.push(`${t} - ${h[i]} ${p}${ew ? ' EW' : ''}`); bets.push({ sel: word(h[i]), odds: dec(p), units: 0, ew }); }
      return { name: `horse: racing list, ${n} runners, no stakes`, text: lines.join('\n'), bets };
    },
    (r, h) => { // two courses with a header each
      const [c1, c2] = shuffle(r, COURSES); const a = 2, b = 2; const bets = []; const lines = [`${c1} 🏇`];
      for (let i = 0; i < a + b; i++) { if (i === a) lines.push('', c2); const p = pick(r, FRACS); const t = `${String(12 + i).padStart(2, '0')}:${pick(r, ['10', '45'])}`; lines.push(`${t} ${h[i]} ${p}`); bets.push({ sel: word(h[i]), odds: dec(p), units: 0 }); }
      return { name: 'horse: two courses in one post', text: lines.join('\n'), bets };
    },
    (r, h) => { // "&" joins two runners in one race, EW follows the price it's next to
      const course = pick(r, COURSES); const p1 = pick(r, FRACS), p2 = pick(r, FRACS), p3 = pick(r, FRACS);
      return { name: 'horse: two runners joined by "&", EW on the second', text: `${course} ⛰️\n10:45 - ${h[0]} ${p1} & ${h[1]} ${p2} EW\n12:27 - ${h[2]} ${p3} EW`,
        bets: [{ sel: word(h[0]), odds: dec(p1), units: 0 }, { sel: word(h[1]), odds: dec(p2), units: 0, ew: true }, { sel: word(h[2]), odds: dec(p3), units: 0, ew: true }] };
    },
    (r, h) => { // racing list with a unit size on every line
      const course = pick(r, COURSES); const n = 2 + Math.floor(r() * 3); const bets = []; const lines = [course];
      for (let i = 0; i < n; i++) { const p = pick(r, FRACS); const u = pick(r, UNITS); lines.push(`${String(13 + i).padStart(2, '0')}:${pick(r, ['00', '30'])} ${h[i]} ${p} (${u}u)`); bets.push({ sel: word(h[i]), odds: dec(p), units: u }); }
      return { name: `horse: racing list, ${n} runners, a unit size each`, text: lines.join('\n'), bets };
    },
  ],
  acca: [
    (r, h) => { const a = pick(r, [2.5, 3, 4, 5.5, 6]), b = pick(r, [2, 3.5, 4, 5]); const u = pick(r, UNITS); return { name: 'horse: double of two horses', text: `Double: ${h[0]} & ${h[1]} @ ${r2(a * b)} ${unitText(r, u)}`, bets: [{ sel: word(h[0]), odds: r2(a * b), units: u, type: 'Double' }] }; },
  ],
};

// ---- football -------------------------------------------------------------------------------
const football = {
  single: [
    (r) => { const [h, a] = pick(r, TEAMS); const d = pick(r, DECS); const u = pick(r, UNITS); return { name: 'football: team to win', text: `${h} to win @ ${d} ${unitText(r, u)}`, bets: [{ sel: word(h), odds: d, units: u }] }; },
    (r) => { const [h, a] = pick(r, TEAMS); const line = pick(r, ['1.5', '2.5', '3.5']); const d = pick(r, DECS); const u = pick(r, UNITS); return { name: 'football: over goals line', text: `${h} v ${a}: Over ${line} goals @ ${d} ${unitText(r, u)}`, bets: [{ sel: word(`over ${line}`), odds: d, units: u }] }; },
    (r) => { const [h, a] = pick(r, TEAMS); const p = pick(r, FRACS); const u = pick(r, UNITS); return { name: 'football: BTTS, fractional price', text: `BTTS Yes — ${h} v ${a} — ${p} — ${unitText(r, u)}`, bets: [{ sel: /btts|both teams/i, odds: dec(p), units: u }] }; },
    (r) => { const pl = pick(r, PLAYERS); const p = pick(r, FRACS); const u = pick(r, UNITS); return { name: 'football: anytime goalscorer', text: `${pl} anytime goalscorer ${p} ${unitText(r, u)}`, bets: [{ sel: word(pl), odds: dec(p), units: u }] }; },
    (r) => { const [h] = pick(r, TEAMS); const hc = pick(r, ['-1.5', '-1', '+1.5', '-0.5']); const d = pick(r, DECS); const u = pick(r, UNITS); return { name: 'football: Asian handicap', text: `${h} ${hc} AH at ${d} ${unitText(r, u)}`, bets: [{ sel: word(h), odds: d, units: u }] }; },
    (r) => { const pl = pick(r, PLAYERS); const n = pick(r, ['0.5', '1.5']); const d = pick(r, DECS); const u = pick(r, UNITS); return { name: 'football: player shots on target', text: `${pl} over ${n} shots on target @ ${d} ${unitText(r, u)}`, bets: [{ sel: word(pl), odds: d, units: u }] }; },
    (r) => { const [h, a] = pick(r, TEAMS); const n = pick(r, ['8.5', '9.5', '10.5']); const d = pick(r, DECS); const u = pick(r, UNITS); return { name: 'football: corners line', text: `Corners: ${h} v ${a} over ${n} @ ${d} ${unitText(r, u)}`, bets: [{ sel: word(`over ${n}`), odds: d, units: u }] }; },
    (r) => { const pl = pick(r, PLAYERS); const d = pick(r, DECS); const u = pick(r, UNITS); return { name: 'football: player to be carded, no event', text: `${pl} to be shown a card ${d} ${unitText(r, u)}`, bets: [{ sel: word(pl), odds: d, units: u }] }; },
  ],
  boost: [
    (r) => { const pl = pick(r, PLAYERS); const p = pick(r, FRACS); const u = pick(r, UNITS); const pct = pick(r, [10, 20, 25, 30, 50]); const wording = pick(r, [`+${pct}% winnings boost`, `${pct}% boost`, `Profit Boost ${pct}%`, `+${pct}% WB`]); return { name: 'football: winnings boost on a single', text: `${pl} anytime goalscorer ${p} ${wording} ${unitText(r, u)}`, bets: [{ sel: word(pl), odds: dec(p), units: u, boost: pct / 100 }] }; },
    (r) => { const ts = shuffle(r, TEAMS).slice(0, 2).map((x) => x[0]); const [d1, d2] = [pick(r, DECS), pick(r, DECS)]; const u1 = pick(r, UNITS), u2 = pick(r, UNITS); const pct = pick(r, [20, 25, 50]); return { name: 'football: two bets, only the second boosted', text: `${ts[0]} to win @ ${d1} ${u1}u\n${ts[1]} to win @ ${d2} ${u2}u (${pct}% boost)`, bets: [{ sel: word(ts[0]), odds: d1, units: u1, boost: 0 }, { sel: word(ts[1]), odds: d2, units: u2, boost: pct / 100 }] }; },
    (r) => { const pl = pick(r, PLAYERS); const u = pick(r, UNITS); return { name: 'football: a price boost, not a winnings boost', text: `${pl} anytime boosted to 4/1 (was 3/1) ${unitText(r, u)}`, bets: [{ sel: word(pl), odds: 5, units: u, boost: 0 }] }; },
    (r) => { const ts = shuffle(r, TEAMS).slice(0, 2).map((x) => x[0]); const [a, b] = [pick(r, DECS), pick(r, DECS)]; const u = pick(r, UNITS); const pct = pick(r, [20, 25, 40]); return { name: 'football: boosted double', text: `Double: ${ts[0]} & ${ts[1]} to win @ ${r2(a * b)}\n${pct}% acca boost ${unitText(r, u)}`, bets: [{ sel: word(ts[0]), odds: r2(a * b), units: u, boost: pct / 100, type: 'Double' }] }; },
  ],
  acca: [
    (r) => { const t = shuffle(r, TEAMS).slice(0, 2).map((x) => x[0]); const [a, b] = [pick(r, DECS), pick(r, DECS)]; const u = pick(r, UNITS); return { name: 'football: double, two different matches', text: `Double: ${t[0]} to win & ${t[1]} to win @ ${r2(a * b)} ${unitText(r, u)}`, bets: [{ sel: word(t[0]), odds: r2(a * b), units: u, type: 'Double' }] }; },
    (r) => { const t = shuffle(r, TEAMS).slice(0, 3).map((x) => x[0]); const ds = [2, 1.5, 2.5].map((x) => x); const u = pick(r, UNITS); const tot = r2(ds[0] * ds[1] * ds[2]); return { name: 'football: treble, legs listed', text: `Treble: ${t.join(', ')} all to win @ ${tot} ${unitText(r, u)}`, bets: [{ sel: word(t[0]), odds: tot, units: u, type: 'Treble' }] }; },
    (r) => { const t = shuffle(r, TEAMS).slice(0, 4); const u = pick(r, UNITS); const tot = pick(r, [12.5, 18, 22.5, 30]); return { name: 'football: fourfold with mixed markets', text: `Acca (4 legs)\n${t[0][0]} to win\nOver 2.5 goals ${t[1][0]} v ${t[1][1]}\nBTTS ${t[2][0]} v ${t[2][1]}\n${t[3][0]} DNB\nOdds ${tot} · ${unitText(r, u)}`, bets: [{ sel: word(t[0][0]), odds: tot, units: u, type: 'Accumulator' }] }; },
  ],
  builder: [
    (r) => { const [h, a] = pick(r, TEAMS); const [p1, p2] = shuffle(r, PLAYERS); const price = pick(r, [4.7, 6.5, 10.25, 17.22, 8.5]); const u = pick(r, UNITS); return { name: 'football: bet builder, legs with +', text: `${h} v ${a} bet builder: ${p1} to score + ${h} win + over 2.5 goals @ ${price} ${unitText(r, u)}`, bets: [{ sel: word(p1), odds: price, units: u, type: 'Bet builder' }] }; },
    (r) => { const [h, a] = pick(r, TEAMS); const [p1, p2] = shuffle(r, PLAYERS); const price = pick(r, [4.7, 6.5, 10.25, 17.22]); const u = pick(r, UNITS); return { name: 'football: builder, fouls and cards legs', text: `BB (${h} v ${a}):\n${p1} 2+ fouls won\n${p2} 1+ fouls committed\nBoth teams 2+ cards\nPrice ${price} — ${unitText(r, u)}`, bets: [{ sel: word(p1), odds: price, units: u, type: 'Bet builder' }] }; },
    (r) => { const [h, a] = pick(r, TEAMS); const pl = pick(r, PLAYERS); const price = pick(r, [3.5, 5.5, 9]); const u = pick(r, UNITS); return { name: 'football: same game multi, one line', text: `SGM ${h} v ${a} - ${pl} 1+ SOT / ${h} to win / corners over 9.5 = ${price} (${u}u)`, bets: [{ sel: word(pl), odds: price, units: u, type: 'Bet builder' }] }; },
  ],
  multi: [
    (r) => { const ts = shuffle(r, TEAMS).slice(0, 3).map((x) => x[0]); const us = shuffle(r, UNITS).slice(0, 3); const ds = [pick(r, DECS), pick(r, DECS), pick(r, DECS)];
      return { name: 'football: three separate bets, three unit sizes', text: ts.map((t, i) => `${t} to win @ ${ds[i]} ${us[i]}u`).join('\n'), bets: ts.map((t, i) => ({ sel: word(t), odds: ds[i], units: us[i], type: 'Single' })) }; },
    (r) => { const pl = shuffle(r, PLAYERS).slice(0, 3); const us = [1, 0.25, 0.1]; return { name: 'football: same player markets, units listed underneath', text: `${pl[0]} to score\n${pl[0]} to score 2+\n${pl[0]} hat-trick\n\n${us.map((u) => `${u}u`).join('\n')}`, bets: [{ sel: /score(?!\s*2)/i, units: us[0] }, { sel: /2\+|brace/i, units: us[1] }, { sel: /hat/i, units: us[2] }] }; },
    (r) => { const ts = shuffle(r, TEAMS).slice(0, 2); const u1 = pick(r, UNITS), u2 = pick(r, UNITS); const d1 = pick(r, DECS), d2 = pick(r, DECS); return { name: 'football: a single and a double in one post', text: `1) ${ts[0][0]} to win @ ${d1} ${u1}u\n2) Double: ${ts[0][1]} & ${ts[1][0]} to win @ ${r2(d2 * 2)} ${u2}u`, bets: [{ sel: word(ts[0][0]), odds: d1, units: u1, type: 'Single' }, { sel: word(ts[0][1]), odds: r2(d2 * 2), units: u2, type: 'Double' }] }; },
  ],
};

// ---- other sports ---------------------------------------------------------------------------
const other = {
  single: [
    (r) => { const d = pick(r, DECS); const u = pick(r, UNITS); return { name: 'tennis: player to win', text: `Sinner to win @ ${d} ${unitText(r, u)}`, bets: [{ sel: /sinner/i, odds: d, units: u }] }; },
    (r) => { const u = pick(r, UNITS); return { name: 'basketball: spread', text: `NBA: Celtics -4.5 @ 1.91 ${unitText(r, u)}`, bets: [{ sel: /celtics/i, odds: 1.91, units: u }] }; },
    (r) => { const p = pick(r, FRACS); const u = pick(r, UNITS); return { name: 'darts: fractional price', text: `Darts: Littler to win ${p} ${unitText(r, u)}`, bets: [{ sel: /littler/i, odds: dec(p), units: u }] }; },
    (r) => { const u = pick(r, UNITS); return { name: 'American odds', text: `Lakers ML +150 ${unitText(r, u)}`, bets: [{ sel: /lakers/i, odds: 2.5, units: u }] }; },
    (r) => { const p = pick(r, FRACS); const u = pick(r, UNITS); return { name: 'golf: each-way outright', text: `Scheffler to win The Masters ${p} EW (1/5 odds, 6 places) ${unitText(r, u)}`, bets: [{ sel: /scheffler/i, odds: dec(p), units: u, ew: true }] }; },
  ],
  acca: [
    (r) => { const u = pick(r, UNITS); return { name: 'mixed-sport double', text: `Double: Sinner to win & Celtics to win @ 3.4 ${unitText(r, u)}`, bets: [{ sel: /sinner/i, odds: 3.4, units: u, type: 'Double' }] }; },
  ],
  multi: [
    (r) => { const u1 = pick(r, UNITS), u2 = pick(r, UNITS); return { name: 'two sports in one post, a unit size each', text: `Sinner to win 1.45 ${u1}u. Celtics -4.5 1.91 ${u2}u`, bets: [{ sel: /sinner/i, odds: 1.45, units: u1 }, { sel: /celtics/i, odds: 1.91, units: u2 }] }; },
  ],
};

export const TIP_CATEGORIES = [
  { key: 'standard', label: 'The standard set', types: [], fixed: true },
  { key: 'horse', label: 'Horse racing', types: [['single', 'Single runners'], ['ew', 'Each-way'], ['card', 'Racing lists'], ['acca', 'Doubles']] },
  { key: 'football', label: 'Football', types: [['single', 'Singles'], ['acca', 'Accumulators'], ['builder', 'Bet builders'], ['multi', 'Several bets in one post'], ['boost', 'Winnings boosts']] },
  { key: 'other', label: 'Other sports', types: [['single', 'Singles'], ['acca', 'Accumulators'], ['multi', 'Several bets in one post']] },
  { key: 'mixed', label: 'Everything mixed', types: [['single', 'Singles'], ['ew', 'Each-way'], ['card', 'Racing lists'], ['acca', 'Accumulators'], ['builder', 'Bet builders'], ['multi', 'Several bets in one post'], ['boost', 'Winnings boosts']] },
];
export const MAX_GENERATED = 40;

const POOLS = { horse, football, other };

// Build `count` samples for a category, using only the chosen bet types. Same seed, same samples.
export function generateCases({ category = 'horse', count = 10, types = [], seed = Date.now() } = {}) {
  const cat = TIP_CATEGORIES.find((c) => c.key === category);
  if (!cat || cat.fixed) throw new Error('Unknown category');
  const n = Math.max(1, Math.min(MAX_GENERATED, Math.round(Number(count) || 10)));
  const allowed = new Set((Array.isArray(types) && types.length ? types : cat.types.map((t) => t[0])).filter((t) => cat.types.some((x) => x[0] === t)));
  if (!allowed.size) throw new Error('Pick at least one type of bet');
  const r = rng(Number(seed) || 1);

  // Every (pool, type, template) combination that's allowed; dealt out shuffled and repeated, so a run
  // uses as many different layouts as it can before reusing one.
  const combos = [];
  const pools = category === 'mixed' ? Object.entries(POOLS) : [[category, POOLS[category]]];
  for (const [, pool] of pools) for (const [type, templates] of Object.entries(pool)) if (allowed.has(type)) for (const t of templates) combos.push({ type, t });
  if (!combos.length) throw new Error('Nothing to build for that choice');

  let deck = [];
  let names = shuffle(r, HORSES);
  const cases = [];
  for (let i = 0; i < n; i++) {
    if (!deck.length) deck = shuffle(r, combos);
    const { t } = deck.pop();
    if (names.length < 8) names = names.concat(shuffle(r, HORSES));
    const used = names.splice(0, 8); // enough fresh horse names for the biggest racing list
    const c = t(r, used);
    cases.push({ ...c, name: `${i + 1}. ${c.name}` });
  }
  return cases;
}
