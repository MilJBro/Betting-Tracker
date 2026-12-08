// The "did you know you can scan a slip?" nudge shown after someone types a bet
// in by hand. It has to be useful, not naggy, so it stops once they've used a
// scan (or asked not to see it), and is otherwise limited to a few showings,
// at most one a day. Stored per browser; every read and write is guarded.
const KEY = 'bt_scan_tip';
const MAX_SHOWS = 5;
const GAP_MS = 24 * 3600 * 1000;

const read = () => {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
};
const write = (patch) => {
  try { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch })); } catch { /* storage blocked: fine */ }
};

export function shouldShowScanTip({ now = Date.now(), state = read() } = {}) {
  if (state.off || state.scanned) return false;
  const n = state.n || 0;
  if (n >= MAX_SHOWS) return false;
  if (state.at && now - state.at < GAP_MS) return false;
  return true;
}
export const recordScanTipShown = () => write({ n: (read().n || 0) + 1, at: Date.now() });
export const hideScanTipForever = () => write({ off: true });
export const recordScanUsed = () => write({ scanned: true });
