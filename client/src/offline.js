// Offline support for the page side.
//  • tracks whether we're offline (browser says so, a request couldn't reach the
//    server, or the service worker had to answer from saved data)
//  • keeps a small outbox of bets added while offline and sends them later
const OUTBOX_KEY = 'bt_outbox';
const listeners = new Set();
let offline = typeof navigator !== 'undefined' && navigator.onLine === false;

const read = () => {
  try { const v = JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]'); return Array.isArray(v) ? v : []; }
  catch { return []; }
};
const write = (list) => {
  try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(list)); } catch { /* storage full/blocked */ }
};
const emit = () => listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });

export const isOffline = () => offline;
export function setOffline(v) {
  if (offline === v) return;
  offline = v;
  emit();
}
export const pendingBets = () => read();
export const pendingCount = () => read().length;

export function subscribeOffline(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function queueBet(body) {
  const list = read();
  list.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), body, at: Date.now() });
  write(list);
  emit();
}
// Bets saved on this phone but not sent yet, shaped like the ones from the server so
// they can sit in the list (marked _queued) until they're added for real.
export function queuedBetsFor(trackerId) {
  return [...read(), ...justSent]
    .filter((q) => !trackerId || q.body.tracker_id === trackerId)
    .map((q) => {
      const b = q.body || {};
      const stake = Number(b.stake) || 0;
      const odds = Number(b.odds) || 0;
      const payout = b.payout === '' || b.payout == null ? null : Number(b.payout);
      return {
        boost: 0, tags: [], legs: [], each_way: false, ...b,
        id: 'q-' + q.id,
        placed_at: /^\d{4}-\d{2}-\d{2}/.test(String(b.placed_at || '')) ? String(b.placed_at).slice(0, 10) : new Date(q.at).toISOString().slice(0, 10),
        stake, odds,
        status: b.status || 'pending',
        payout: b.status === 'lost' ? 0 : b.status === 'won' && !b.each_way && !payout ? Number((stake * odds).toFixed(2)) : payout,
        created_at: new Date(q.at).toISOString(),
        _queued: true,
        _sent: justSent.includes(q),
      };
    });
}
export function clearOutbox() { write([]); emit(); }

// A fetch that never got an HTTP answer (no signal, DNS, server unreachable).
export const isNetworkError = (err) => !!err && !err.status && !err.timeout;

let flushing = false;
// Bets just sent: kept in the list until the page has re-read the server's list, so they never blink out.
let justSent = [];
export function clearJustSent() { if (justSent.length) { justSent = []; emit(); } }
// Sends queued bets one by one. `post` is the API's POST; resolves to
// { sent, failed: [message] }. Stops quietly if we're still offline.
export async function flushOutbox(post) {
  if (flushing) return { sent: 0, failed: [] };
  flushing = true;
  let sent = 0;
  const failed = [];
  try {
    for (;;) {
      const item = read()[0];
      if (!item) break;
      try {
        await post('/bets', item.body);
        justSent.push(item);
        sent += 1;
      } catch (err) {
        if (isNetworkError(err) || err?.timeout || err?.status >= 500) break; // try again later
        failed.push(err?.message || 'could not be added'); // rejected for good: drop it
      }
      write(read().filter((x) => x.id !== item.id));
      emit();
    }
  } finally {
    flushing = false;
  }
  return { sent, failed };
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => setOffline(true));
  window.addEventListener('online', () => setOffline(false));
}
