// The "did you know you can scan a slip?" nudges shown after someone types a bet in by hand.
// They are spaced by how many bets the person has typed, not by time:
//   · after their 1st typed bet: point out scanning
//   · after the 4th (three more): point out scanning again
//   · after the 9th (five more): point out scanning and Pro together, or just Pro if scanning no
//     longer applies to them
// Ignoring a prompt is fine, the count carries on. Scanning a slip, or "Don't show again", stops the
// scan prompts. The count is stored per person on this device; every read and write is guarded.
const KEY = 'bt_scan_nudge';
const OLD_KEY = 'bt_scan_tip'; // the older once-a-day version: only its "scanned" and "off" are carried over

export const NUDGE_AT = [1, 4, 9];

const parse = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch { return {}; } };
const keyFor = (userId) => `${KEY}:${userId || 'anon'}`;

function read(userId) {
  const mine = parse(keyFor(userId));
  if (mine.manual != null || mine.off != null || mine.scanned != null) return mine;
  const old = parse(OLD_KEY);
  return { manual: 0, off: !!old.off, scanned: !!old.scanned };
}
function write(userId, patch) {
  try { localStorage.setItem(keyFor(userId), JSON.stringify({ ...read(userId), ...patch })); } catch { /* storage blocked: fine */ }
}

/**
 * Pure: given what we know and one more typed bet, what (if anything) should be shown?
 * `canScan` = scanning is switched on and still useful to them (not a free account that has used up its scans).
 * Returns { state, nudge, stage } where nudge is null, 'scan', 'scan_pro' or 'pro'.
 */
export function advance(state, { pro = false, canScan = true } = {}) {
  const manual = (state.manual || 0) + 1;
  const stage = NUDGE_AT.indexOf(manual);
  const next = { ...state, manual };
  if (stage < 0) return { state: next, nudge: null, stage };
  const scanOk = canScan && !state.scanned && !state.off;
  let nudge = null;
  if (stage < 2) nudge = scanOk ? 'scan' : null;
  else if (pro) nudge = scanOk ? 'scan' : null;
  else nudge = scanOk ? 'scan_pro' : 'pro';
  return { state: next, nudge, stage };
}

/** Count one more typed bet for this person and say which prompt, if any, to show now. */
export function recordManualBet(userId, ctx) {
  const r = advance(read(userId), ctx);
  write(userId, { manual: r.state.manual });
  return { nudge: r.nudge, stage: r.stage };
}
export const hideScanTipForever = (userId) => write(userId, { off: true });
export const recordScanUsed = (userId) => write(userId, { scanned: true });
