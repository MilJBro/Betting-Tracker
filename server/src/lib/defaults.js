// Default per-user customization. Everything about how the tracker looks and
// what it shows lives here so the whole dashboard is user-controlled.

export const DEFAULT_SETTINGS = {
  // Appearance
  theme: {
    mode: 'dark', // 'dark' | 'light'
    primary: '#22c55e', // accent / brand colour of the dashboard
    accent: '#3b82f6',
    background: '#0b1120', // used in dark mode
    surface: '#111a2e',
    font: 'system',
  },
  currency: 'GBP', // GBP | USD | EUR | AUD | CAD
  oddsFormat: 'decimal', // 'decimal' | 'fractional' | 'american'

  // Default time window the Stats page opens on: '7d' | '30d' | '90d' | 'ytd' | 'all'.
  defaultRange: 'all',
  // Which stat tiles show on the Dashboard, in order. 2–4 of the catalog keys.
  dashTiles: ['netProfit', 'winRate', 'totalBets', 'avgStake'],

  // Staking display. Money is always the source of truth; `unitSize` is the
  // currency value of 1 unit, used to convert to/from units.
  staking: {
    mode: 'currency', // 'currency' | 'units' | 'both'
    unitSize: 10, // e.g. 1u = £10
  },

  // Pre-fill values for a new bet, to save typing the same thing each time.
  // Empty = no default. `stake` is in the account currency (or units when the
  // user stakes in units — the form converts as usual).
  defaults: {
    stake: '',
    bookmaker: '',
    sport: '', // set when someone only bets on one sport, so new bets start with it filled in
  },

  // Teams the user has entered on a bet, remembered for autocomplete. Kept
  // sorted alphabetically. Grows as new teams are used.
  teams: [],

  // Bankroll tracking. `starting` is the bankroll you began with (in the
  // account currency); current balance is derived as starting + net profit.
  bankroll: {
    starting: 0,
  },

  // Which summary stat cards appear on the dashboard, and in what order.
  // Users can toggle any of these off if they don't care about them.
  // A calm default set — four cards. The rest are available in Customise.
  statCards: [
    { key: 'netProfit', enabled: true },
    { key: 'roi', enabled: true },
    { key: 'winRate', enabled: true },
    { key: 'pending', enabled: true },
    { key: 'totalStaked', enabled: false },
    { key: 'totalBets', enabled: false },
    { key: 'biggestWin', enabled: false },
    { key: 'currentStreak', enabled: false },
  ],

  // The home screen's widgets, in the order they appear. People can hide, show and reorder them.
  dashWidgets: [
    { key: 'tiles', enabled: true },
    { key: 'profit', enabled: true },
    { key: 'quickStats', enabled: true },
    { key: 'recent', enabled: true },
    { key: 'openBets', enabled: true },
    { key: 'bankroll', enabled: false },
    { key: 'offers', enabled: false },
  ],

  // Which dashboard sections/widgets are visible. Sport breakdown and recent
  // bets are off by default (a tap away on other pages) to keep it uncluttered.
  widgets: {
    bankroll: true,
    pendingBets: true,
    profitChart: true,
    sportBreakdown: false,
    recentBets: false,
  },

  // Which fields the user cares about tracking. Hidden fields are removed from
  // the bet form and the table so the tracker only shows what they want.
  fields: {
    sport: true,
    event: true,
    selection: true,
    betType: true,
    bookmaker: true,
    tipster: false, // switched on for users who follow tipsters
    stake: true,
    odds: true,
    status: true,
    payout: true,
    tags: false,
  },

  // Sharing preferences: what a public share page is allowed to reveal.
  sharing: {
    showProfit: true,
    showRoi: true,
    showWinRate: true,
    showStakes: false, // hide raw money amounts by default for privacy
    showRecentBets: true,
    displayName: '',
  },

  // Bettor profile, gathered from the sign-up questionnaire. `onboarded`
  // gates whether the questionnaire still needs to be shown.
  profile: {
    onboarded: false,
    trackingStyle: [], // any of 'own' | 'tipster' (multi-select)
    sports: [],
    frequency: '', // 'daily' | 'weekly' | 'occasional' (single)
    volume: '', // bets per week: 'few' (1-5) | 'some' (6-20) | 'lots' (20+), from the sign-up questions
    goal: [], // any of 'profit' | 'discipline' | 'fun' | 'analyse' (multi-select)
    experience: '', // 'new' | 'casual' | 'experienced' | 'serious' (single)
  },
};

// Keep only known widgets, once each, in the saved order, and add any new ones at the end (switched off).
export function normaliseWidgets(saved) {
  const base = DEFAULT_SETTINGS.dashWidgets;
  const known = new Set(base.map((w) => w.key));
  const seen = new Set();
  const out = [];
  for (const w of Array.isArray(saved) ? saved : []) {
    if (w && known.has(w.key) && !seen.has(w.key)) { seen.add(w.key); out.push({ key: w.key, enabled: w.enabled !== false }); }
  }
  for (const w of base) if (!seen.has(w.key)) out.push({ key: w.key, enabled: w.key === 'tiles' ? true : w.enabled });
  return out;
}

export function mergeSettings(saved) {
  if (!saved) return structuredClone(DEFAULT_SETTINGS);
  const base = structuredClone(DEFAULT_SETTINGS);
  // Heal accounts saved with a zero unit size (an old bug when the box was
  // cleared): fall back to the last size they used, else the default.
  if (saved.staking && !(Number(saved.staking.unitSize) > 0)) {
    const hist = Array.isArray(saved.staking.unitHistory) ? saved.staking.unitHistory : [];
    const last = Number(hist[hist.length - 1]?.size);
    saved = { ...saved, staking: { ...saved.staking, unitSize: last > 0 ? last : base.staking.unitSize } };
  }
  const CURRENCIES = ['GBP', 'USD', 'EUR', 'AUD', 'CAD'];
  if (saved.currency && !CURRENCIES.includes(saved.currency)) saved = { ...saved, currency: base.currency };
  return {
    ...base,
    ...saved,
    theme: { ...base.theme, ...(saved.theme || {}) },
    widgets: { ...base.widgets, ...(saved.widgets || {}) },
    fields: { ...base.fields, ...(saved.fields || {}) },
    sharing: { ...base.sharing, ...(saved.sharing || {}) },
    staking: { ...base.staking, ...(saved.staking || {}) },
    defaults: { ...base.defaults, ...(saved.defaults || {}) },
    bankroll: { ...base.bankroll, ...(saved.bankroll || {}) },
    profile: { ...base.profile, ...(saved.profile || {}) },
    statCards: Array.isArray(saved.statCards) && saved.statCards.length
      ? saved.statCards
      : base.statCards,
    dashWidgets: normaliseWidgets(saved.dashWidgets),
    dashTiles: Array.isArray(saved.dashTiles) && saved.dashTiles.length >= 2
      ? saved.dashTiles
      : base.dashTiles,
  };
}
