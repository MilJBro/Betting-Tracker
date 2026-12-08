// The phone tints the strip behind the clock and battery with the page's theme-color. To look like
// one piece with the app, that strip must be the colour of what sits right under it: the splash
// background while loading, the header's colour inside the app, and a dimmed version of that while
// the side menu or a sheet is open. This keeps <meta name="theme-color"> in step with all of that.
const DIM = [4, 8, 16]; // the dimming layer's colour (see .drawer-overlay / .modal-overlay)

function parseHex(h) {
  const m = String(h).trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const x = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16));
}
const toHex = (rgb) => `#${rgb.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;

export function syncStatusBar() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta || typeof document === 'undefined') return;
  const cs = getComputedStyle(document.documentElement);
  const v = (name) => cs.getPropertyValue(name).trim();
  const splash = !!document.getElementById('boot'); // the start-up screen is always the dark brand one
  const showingApp = document.body.classList.contains('app-view') && !splash;
  const base = splash ? '#0b1120' : (showingApp ? v('--surface') : v('--bg')) || '#0b1120';
  const dim = document.querySelector('.drawer-overlay') ? 0.5 : document.querySelector('.modal-overlay') ? 0.6 : 0;
  const rgb = parseHex(base);
  meta.setAttribute('content', dim && rgb ? toHex(rgb.map((c, i) => c * (1 - dim) + DIM[i] * dim)) : base);
}

export function watchStatusBar() {
  if (typeof document === 'undefined') return;
  // The side menu lives inside the app's own tree and sheets are added to <body>, so watch the whole
  // page, but only re-check once per frame however many changes React makes.
  let queued = false;
  const sync = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; syncStatusBar(); });
  };
  new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-mode'] });
  syncStatusBar();
}
