// A guest is someone who tapped "Get started" and is trying the app before creating an account.
// We ask them to save their progress right after a few of their saves (not on a timer), and always show a small
// banner, so it never gets in the way of actually using the app.
const KEY = 'bt_guest_saves';
export const ASK_AFTER_SAVES = [1, 3, 6, 10];

export const shouldAskAfterSave = (count) => ASK_AFTER_SAVES.includes(count);

const read = (userId) => { try { return Number(JSON.parse(localStorage.getItem(`${KEY}:${userId}`) || '0')) || 0; } catch { return 0; } };

/** Counts one more bet saved as a guest, and returns the new total. */
export function recordGuestSave(userId) {
  const n = read(userId) + 1;
  try { localStorage.setItem(`${KEY}:${userId}`, JSON.stringify(n)); } catch { /* storage blocked: fine */ }
  return n;
}
