// Thin fetch wrapper that attaches the auth token and unwraps JSON errors.
import { setOffline } from './offline.js';

const BASE = '/api';

let token = localStorage.getItem('bt_token') || null;

export function setToken(t) {
  // A different person (or signing out) must never see the previous account's
  // saved offline data.
  if (t !== token && typeof caches !== 'undefined') { try { caches.delete('bb-api-v1'); } catch { /* ignore */ } }
  token = t;
  if (t) localStorage.setItem('bt_token', t);
  else localStorage.removeItem('bt_token');
}

export function getToken() {
  return token;
}

async function request(path, { method = 'GET', body, timeoutMs = 20000 } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  // Hard timeout so a stalled request never hangs the UI forever. Every request
  // gets one by default (iOS can hand a resumed page a dead socket that never
  // settles, which used to wedge the app on the boot splash); callers can pass
  // their own timeoutMs to lengthen it (e.g. the multi-image scan).
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      const e = new Error('Timed out — please try again.');
      e.timeout = true;
      throw e;
    }
    setOffline(true); // no HTTP answer at all
    const e = new Error('Can’t reach Betbooks right now — check your connection and try again.');
    e.network = true;
    throw e;
  } finally {
    clearTimeout(timer);
  }
  // The service worker answers from saved data when the network is down.
  setOffline(res.headers.get('X-From-Cache') === '1');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data; // carries e.g. { upgrade: true, scans } for gated features
    throw err;
  }
  return data;
}

export const api = {
  get: (p, opts) => request(p, opts),
  post: (p, body, opts) => request(p, { method: 'POST', body, ...opts }),
  put: (p, body) => request(p, { method: 'PUT', body }),
  del: (p, body) => request(p, { method: 'DELETE', body }),
};
