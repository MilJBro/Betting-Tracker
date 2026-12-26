// The home screen's widgets: which exist, and how a saved list is tidied. (The server tidies it too; this keeps the
// screen safe if it ever sees an older or odd list.)
export const WIDGET_CATALOG = [
  { key: 'tiles', label: 'Key numbers', desc: 'Your main stats at the top', icon: 'trend' },
  { key: 'profit', label: 'Profit overview', desc: 'Your profit on a chart', icon: 'trend' },
  { key: 'bankroll', label: 'Bankroll', desc: 'Your balance, as it stands', icon: 'bank' },
  { key: 'quickStats', label: 'Quick stats', desc: 'Best win, biggest loss and streaks', icon: 'trophy' },
  { key: 'openBets', label: 'Open bets', desc: 'Bets waiting to be settled', icon: 'bets' },
  { key: 'recent', label: 'Recent activity', desc: 'Your latest bets', icon: 'clock' },
  { key: 'offers', label: 'Free bets and boosts', desc: 'Offers about to run out', icon: 'gift' },
];

export const DEFAULT_WIDGETS = [
  { key: 'tiles', enabled: true }, { key: 'profit', enabled: true }, { key: 'quickStats', enabled: true },
  { key: 'recent', enabled: true }, { key: 'openBets', enabled: true }, { key: 'bankroll', enabled: false }, { key: 'offers', enabled: false },
];

export function resolveWidgets(saved) {
  const known = new Set(WIDGET_CATALOG.map((w) => w.key));
  const seen = new Set();
  const out = [];
  for (const w of Array.isArray(saved) ? saved : []) {
    if (w && known.has(w.key) && !seen.has(w.key)) { seen.add(w.key); out.push({ key: w.key, enabled: w.enabled !== false }); }
  }
  for (const w of DEFAULT_WIDGETS) if (!seen.has(w.key)) out.push({ ...w });
  return out;
}

/** Move the widget at `from` one place up (-1) or down (+1). Returns a new list. */
export function moveWidget(list, from, dir) {
  const to = from + dir;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
