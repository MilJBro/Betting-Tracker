// How the sign-up answers shape the app's starting layout. Pure functions, so they're easy to test. Everything this
// decides is only a starting point: the person can change any of it later in the app.

const TILE_LABELS = {
  netProfit: 'Net profit', roi: 'ROI', winRate: 'Win rate', totalBets: 'Total bets', avgStake: 'Average stake',
  totalStaked: 'Total staked', biggestWin: 'Best win', biggestLoss: 'Biggest loss', currentStreak: 'Current streak',
  longestWin: 'Longest streak', pending: 'Open bets',
};

// The four tiles that best answer each goal, most important first.
export const GOAL_TILES = {
  profit: ['netProfit', 'roi', 'winRate', 'totalStaked'],
  discipline: ['avgStake', 'totalStaked', 'biggestLoss', 'currentStreak'],
  analyse: ['roi', 'winRate', 'netProfit', 'currentStreak'],
  fun: ['netProfit', 'winRate', 'totalBets', 'biggestWin'],
};

// The "deeper stats" tiles (the ones in the Quick stats card) are Pro. Free accounts are never given them.
export const PRO_TILES = ['biggestWin', 'biggestLoss', 'currentStreak', 'longestWin'];
const FILLERS = ['totalBets', 'avgStake', 'pending', 'totalStaked', 'winRate', 'netProfit', 'roi'];

/** Up to four tiles for the chosen goals (taking turns between goals, in the order they were picked).
 *  A free account only gets free tiles; any gaps are filled with other free ones. */
export function tilesFor(goals = [], { pro = false } = {}) {
  const ok = (k) => pro || !PRO_TILES.includes(k);
  const lists = goals.map((g) => (GOAL_TILES[g] || []).filter(ok)).filter((l) => l.length);
  if (!lists.length) return null;
  const out = [];
  for (let i = 0; out.length < 4 && i < 4; i++) {
    for (const l of lists) if (out.length < 4 && l[i] && !out.includes(l[i])) out.push(l[i]);
  }
  for (const k of FILLERS) if (out.length < 4 && !out.includes(k)) out.push(k);
  return out;
}

const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/**
 * answers: { goal: [], sports: [], trackingStyle: [], volume: [] }  (volume holds one of 'few' | 'some' | 'lots')
 * Returns the settings to apply and a short, plain-English list of what was set up.
 */
export function personalise(answers = {}, { pro = false } = {}) {
  const goals = answers.goal || [];
  const sports = answers.sports || [];
  const style = answers.trackingStyle || [];
  const volume = (answers.volume || [])[0] || '';
  const notes = [];

  let dashTiles = tilesFor(goals, { pro });
  // Someone betting a lot needs to see what's still waiting to be settled.
  if (volume === 'lots') {
    const base = dashTiles || ['netProfit', 'winRate', 'totalBets', 'avgStake'];
    dashTiles = base.includes('pending') ? base : [...base.slice(0, 3), 'pending'];
    notes.push('Your open bets are on the dashboard so you can settle them quickly.');
  }
  if (dashTiles) notes.unshift(`Your dashboard leads with ${list(dashTiles.map((k) => k === 'roi' ? 'ROI' : TILE_LABELS[k].toLowerCase()))}.`);

  const oneSport = sports.length === 1 && sports[0] !== 'Other' ? sports[0] : '';
  if (oneSport) notes.push(`${oneSport} is filled in on every new bet, so there's one less thing to tap.`);

  const tipsterFirst = style.includes('tipster');
  if (tipsterFirst) notes.push('The tipster box sits at the top of the bet form.');
  if (volume === 'few') notes.push('Your latest month is open on My bets, so you can see everything without tapping.');

  return { dashTiles, defaultSport: oneSport, hideSport: !!oneSport, tipsterFirst, volume, notes };
}
