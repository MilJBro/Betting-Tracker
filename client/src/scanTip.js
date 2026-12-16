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

// ---- The Pro prompts that fire on a moment, not a count ------------------------------------------------
// Each is pure (state in, decision out) so it can be tested; the wrappers below read and write the device.
// To keep them from piling up, any of them waits until a day has passed since the last Pro prompt of this kind.
const DAY = 24 * 3600 * 1000;
export const PRO_GAP_MS = 20 * 3600 * 1000;
export const WIN_MILESTONES = [25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
export const MAX_TIPSTER_PROMPTS = 3;
const roomForPro = (state, now) => !state.proAt || now - state.proAt >= PRO_GAP_MS;

/** A free account is running out of scans: shown after saving a scanned bet leaves 1 or 0 for the month. */
export function scansLow(state, { remaining, now = Date.now(), month }) {
  if (remaining == null || remaining > 1 || remaining < 0) return { nudge: null, state };
  const key = `${month}:${remaining}`;
  if (state.low === key || !roomForPro(state, now)) return { nudge: null, state };
  return { nudge: { kind: 'scans_low', remaining }, state: { ...state, low: key, proAt: now } };
}

/** A win that takes their all-time profit over a milestone they haven't been congratulated for yet. */
export function winMoment(state, { netProfit, now = Date.now() }) {
  const reached = [...WIN_MILESTONES].reverse().find((m) => netProfit >= m);
  if (!reached || reached <= (state.win || 0) || !roomForPro(state, now)) return { nudge: null, state };
  return { nudge: { kind: 'win', milestone: reached, netProfit }, state: { ...state, win: reached, proAt: now } };
}

/** A bet that names a tipster: offer a separate tracker for them (a Pro feature). Once per tipster, a few in total. */
export function tipsterMoment(state, { tipster, now = Date.now() }) {
  const name = String(tipster || '').trim();
  if (!name) return { nudge: null, state };
  const seen = state.tipsters || [];
  const key = name.toLowerCase();
  if (seen.includes(key) || seen.length >= MAX_TIPSTER_PROMPTS || !roomForPro(state, now)) return { nudge: null, state };
  return { nudge: { kind: 'tipster', tipster: name }, state: { ...state, tipsters: [...seen, key], proAt: now } };
}

// Device wrappers.
function apply(userId, fn, arg) {
  const r = fn(read(userId), arg);
  if (r.nudge) write(userId, r.state);
  return r.nudge;
}
export const noteScansLow = (userId, arg) => apply(userId, scansLow, arg);
export const noteWin = (userId, arg) => apply(userId, winMoment, arg);
export const noteTipster = (userId, arg) => apply(userId, tipsterMoment, arg);
/** The typed-bet sequence's own Pro prompts also count as "a Pro prompt was just shown". */
export const markProShown = (userId) => write(userId, { proAt: Date.now() });
