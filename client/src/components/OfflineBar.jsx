import { useEffect, useState, useCallback } from 'react';
import { api } from '../api.js';
import { useToast } from '../context/ToastContext.jsx';
import { invalidateData } from '../dataCache.js';
import { isOffline, pendingCount, subscribeOffline, flushOutbox } from '../offline.js';

// A slim strip under the top bar: shows when you're offline (so it's clear the
// numbers are saved copies) and when bets added offline are waiting to send.
// It also sends those bets as soon as the connection is back.
export default function OfflineBar() {
  const toast = useToast();
  const [, tick] = useState(0);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => subscribeOffline(() => tick((n) => n + 1)), []);

  const sync = useCallback(async () => {
    if (pendingCount() === 0) return;
    setSyncing(true);
    const { sent, failed } = await flushOutbox((p, b) => api.post(p, b));
    setSyncing(false);
    if (sent) {
      toast(`${sent} bet${sent !== 1 ? 's' : ''} added from while you were offline`, 'success');
      invalidateData();
    }
    failed.forEach((m) => toast(`A bet saved offline couldn’t be added: ${m}`, 'error'));
  }, [toast]);

  // Try on start, whenever the connection returns, when the app comes back to
  // the front, and every so often while bets are waiting.
  useEffect(() => {
    sync();
    const onVis = () => { if (document.visibilityState === 'visible') sync(); };
    window.addEventListener('online', sync);
    document.addEventListener('visibilitychange', onVis);
    const t = setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 20000);
    return () => {
      window.removeEventListener('online', sync);
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(t);
    };
  }, [sync]);

  const off = isOffline();
  const n = pendingCount();
  if (!off && !n) return null;

  return (
    <div className={`offline-bar${off ? '' : ' syncing'}`} role="status">
      {off
        ? `You’re offline — showing saved data${n ? ` · ${n} bet${n !== 1 ? 's' : ''} waiting to send` : ''}`
        : syncing
          ? `Sending ${n} bet${n !== 1 ? 's' : ''} saved offline…`
          : `${n} bet${n !== 1 ? 's' : ''} saved offline — sending soon`}
    </div>
  );
}
