import { useEffect, useState } from 'react';
import { api } from './api.js';
import { FEATURES } from './features.js';

// How many new bets from people you follow since you last opened the feed.
// Checked on load, every few minutes, and when the app comes back to the front.
export function useCommunityUnread() {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!FEATURES.community) return undefined; // switched off: no checking
    let off = false;
    const load = () => api.get('/community/unread').then((d) => { if (!off) setN(d.unread || 0); }).catch(() => {});
    const onSeen = () => setN(0);
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    load();
    const t = setInterval(load, 120000);
    window.addEventListener('bt-community-seen', onSeen);
    document.addEventListener('visibilitychange', onVis);
    return () => { off = true; clearInterval(t); window.removeEventListener('bt-community-seen', onSeen); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  return n;
}
