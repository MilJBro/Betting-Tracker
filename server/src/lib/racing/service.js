// The racing service: asks a provider for the card, keeps a short-lived copy so a crowd of people polling
// doesn't hammer the supplier, and keeps serving the last good copy (marked stale) if the supplier goes down.
import { fakeProvider } from './fakeProvider.js';
import { addDays, isDate, ukDate } from './time.js';

const TTL_MS = Number(process.env.RACING_CACHE_MS) || 15_000;

// Only the demo feed exists so far. A real supplier plugs in here: write a provider with the same two
// methods as fakeProvider (getDay, getRace) and choose it by name from RACING_PROVIDER.
const PROVIDERS = { demo: fakeProvider };
const wanted = (process.env.RACING_PROVIDER || 'demo').toLowerCase();
if (!PROVIDERS[wanted]) console.warn(`[racing] unknown RACING_PROVIDER "${wanted}", using the demo feed`);
let provider = PROVIDERS[wanted] || fakeProvider;
const cache = new Map();     // key -> { at, data }
const inflight = new Map();  // key -> Promise (one fetch at a time per key)

export function setProvider(p) { provider = p || fakeProvider; cache.clear(); inflight.clear(); }
export function getProviderInfo() { return { name: provider.name, demo: !!provider.demo }; }

async function cached(key, fetcher, nowMs) {
  const hit = cache.get(key);
  if (hit && nowMs - hit.at < TTL_MS) return { data: hit.data, at: hit.at, stale: false };
  if (!inflight.has(key)) {
    inflight.set(key, (async () => {
      try {
        const data = await fetcher();
        cache.set(key, { at: nowMs, data });
        return { data, at: nowMs, stale: false };
      } catch (e) {
        // The supplier is down: show the last good copy, clearly marked, rather than nothing.
        if (hit) return { data: hit.data, at: hit.at, stale: true };
        throw e;
      } finally {
        inflight.delete(key);
      }
    })());
  }
  return inflight.get(key);
}

/** 'today' | 'tomorrow' (or an explicit date within that window) -> the UK date, or null if not allowed. */
export function resolveDay(day, nowMs = Date.now()) {
  const today = ukDate(nowMs);
  if (day === undefined || day === '' || day === 'today') return today;
  if (day === 'tomorrow') return addDays(today, 1);
  if (isDate(day) && (day === today || day === addDays(today, 1))) return day;
  return null;
}

export async function getCard(date, nowMs = Date.now()) {
  const r = await cached('card:' + date, () => provider.getDay(date, nowMs), nowMs);
  return { ...r.data, demo: !!provider.demo, provider: provider.name, updatedAt: new Date(r.at).toISOString(), stale: r.stale };
}

export async function getRace(id, nowMs = Date.now()) {
  const date = String(id).split('~')[0];
  if (!resolveDay(date, nowMs)) return null;
  const r = await cached('race:' + id, async () => (await provider.getRace(id, nowMs)) || { __missing: true }, nowMs);
  if (r.data.__missing) return null;
  return { ...r.data, demo: !!provider.demo, updatedAt: new Date(r.at).toISOString(), stale: r.stale };
}
