// Betbooks service worker — makes the app installable AND usable offline.
//
// Freshness rules (so nobody is ever pinned to an old build):
//  • Pages (navigations) are NETWORK-FIRST. The cached shell is only used when
//    the network fails or is very slow.
//  • Built files (/assets/*) have content-hashed names, so they are cache-first
//    and every new release gets its own cache; old ones are deleted on activate.
//  • Data (GET /api/...) is NETWORK-FIRST too. A saved copy is only served when
//    the network is down, and those responses are tagged `X-From-Cache` so the
//    app can show "offline — showing saved data".
//
// __BUILD__ and __PRECACHE__ are filled in by the Vite build (see vite.config.js).
// When they are not replaced (dev server) the worker does no caching at all.
const BUILD = '__BUILD__';
const PRECACHE = '__PRECACHE__';
const ACTIVE = !BUILD.startsWith('__');
const STATIC = `bb-static-${BUILD}`;
const API = 'bb-api-v1';      // saved data; cleared by the page on sign-in / sign-out
const FONTS = 'bb-fonts-v1';

// Only these API reads are worth keeping for offline use.
const API_OK = /^\/api\/(auth\/me|bets|trackers|plan|settings)(\/|$)/;
const SHELL = '/';
const NAV_TIMEOUT_MS = 6000;
const API_TIMEOUT_MS = 10000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (ACTIVE) {
      const cache = await caches.open(STATIC);
      const urls = PRECACHE === '__PRECACHE__' ? [] : JSON.parse(PRECACHE);
      // One at a time-ish; a single failure must not block the install.
      await Promise.all(urls.map((u) =>
        fetch(u, { cache: 'reload' }).then((r) => (r.ok ? cache.put(u, r) : null)).catch(() => {})
      ));
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([STATIC, API, FONTS]);
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const withTimeout = (p, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('timeout')), ms);
  p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

// Same body, plus a header the app uses to know it is looking at saved data.
function tagged(res) {
  const headers = new Headers(res.headers);
  headers.set('X-From-Cache', '1');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function navigate(request) {
  try {
    const res = await withTimeout(fetch(request), NAV_TIMEOUT_MS);
    // Keep the shell fresh whenever the home page is fetched normally.
    if (res.ok && new URL(request.url).pathname === SHELL) {
      const copy = res.clone();
      caches.open(STATIC).then((c) => c.put(SHELL, copy)).catch(() => {});
    }
    return res;
  } catch {
    const cached = await caches.match(SHELL, { cacheName: STATIC });
    return cached || Response.error();
  }
}

async function assetFirst(request) {
  const cached = await caches.match(request, { cacheName: STATIC });
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) {
    const copy = res.clone();
    caches.open(STATIC).then((c) => c.put(request, copy)).catch(() => {});
  }
  return res;
}

async function apiRead(request) {
  const cache = await caches.open(API);
  const key = new Request(request.url); // ignore Authorization etc. in the key
  try {
    const res = await withTimeout(fetch(request), API_TIMEOUT_MS);
    if (res.ok) {
      cache.put(key, res.clone()).catch(() => {});
      return res;
    }
    // The server is waking up / bad gateway: prefer saved data if we have it.
    if (res.status >= 502) {
      const saved = await cache.match(key);
      if (saved) return tagged(saved);
    }
    return res;
  } catch {
    const saved = await cache.match(key);
    return saved ? tagged(saved) : Response.error();
  }
}

// Google Fonts: show the saved copy straight away, refresh it in the background.
async function fontsStale(request) {
  const cache = await caches.open(FONTS);
  const saved = await cache.match(request);
  const fresh = fetch(request)
    .then((res) => { if (res.ok || res.type === 'opaque') cache.put(request, res.clone()).catch(() => {}); return res; })
    .catch(() => null);
  return saved || (await fresh) || Response.error();
}

self.addEventListener('fetch', (event) => {
  if (!ACTIVE) return;
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(fontsStale(req));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    if (API_OK.test(url.pathname)) event.respondWith(apiRead(req));
    return;
  }
  if (req.mode === 'navigate') {
    event.respondWith(navigate(req));
    return;
  }
  if (url.pathname.startsWith('/assets/') || /\.(png|svg|ico|webmanifest)$/.test(url.pathname)) {
    event.respondWith(assetFirst(req));
  }
});

// ---- Push notifications -------------------------------------------------------------------
// Works whether or not the caching above is active.
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { /* plain text */ }
  event.waitUntil(self.registration.showNotification(d.title || 'Betbooks', {
    body: d.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: d.tag || undefined,
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.location.origin)) {
        await w.focus();
        if ('navigate' in w) { try { await w.navigate(target); } catch { /* ignore */ } }
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
