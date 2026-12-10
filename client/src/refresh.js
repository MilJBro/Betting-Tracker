// "Refresh the app" for the installed app, which has no browser reload button.
//  · requestRefresh()       soft: throw away what's cached, re-fetch trackers and re-open the page on screen
//  · requestRefresh(true)   full: reload the whole app (also picks up a newly released version)
const subs = new Set();
export const onRefreshRequest = (fn) => { subs.add(fn); return () => subs.delete(fn); };
export function requestRefresh(hard = false) {
  if (hard) { window.location.reload(); return; }
  subs.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
}
