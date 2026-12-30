import { api } from './api.js';
import { acquisition } from './analytics.js';

// X (Twitter) ad tracking. It does nothing unless (1) the site has been given X's pixel and sign-up event IDs,
// (2) the visitor arrived from X, and (3) they said yes to the banner. The only thing sent to X is "a visit" and
// "an account was created". Never bets, emails or any account details.
const KEY = 'bt_ads_consent'; // 'yes' | 'no'

export const consent = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const setConsent = (v) => { try { localStorage.setItem(KEY, v); } catch { /* ignore */ } };

// The owner's own devices are never tracked.
const ownerDevice = () => { try { return localStorage.getItem('bt_notrack') === '1'; } catch { return false; } };

// Did this visitor come from X? (a ?ref=x… tag on the link, or X as the referring site)
export function fromX() {
  const { ref = '', host = '' } = acquisition() || {};
  return /^(x|twitter|tw)([-_.\s]|$)/i.test(ref) || /^(t\.co|(www\.|mobile\.|m\.)?(twitter|x)\.com)$/i.test(host);
}

let cfgPromise = null;
export function trackingConfig() {
  if (!cfgPromise) cfgPromise = api.get('/pricing').then((d) => d?.xPixel || null).catch(() => null);
  return cfgPromise;
}

let loaded = false;
function loadPixel(pixelId) {
  if (loaded) return;
  loaded = true;
  // X's standard pixel snippet: queue calls until its script has arrived.
  // eslint-disable-next-line
  !function (e, t, n, s, u, a) { e.twq || (s = e.twq = function () { s.exe ? s.exe.apply(s, arguments) : s.queue.push(arguments); }, s.version = '1.1', s.queue = [], u = t.createElement(n), u.async = !0, u.src = 'https://static.ads-twitter.com/uwt.js', a = t.getElementsByTagName(n)[0], a.parentNode.insertBefore(u, a)); }(window, document, 'script');
  window.twq('config', pixelId);
}

/** Start the pixel for someone who said yes (and came from X). Safe to call any number of times. */
export async function startAdTracking() {
  try {
    if (ownerDevice() || consent() !== 'yes' || !fromX()) return;
    const cfg = await trackingConfig();
    if (cfg) loadPixel(cfg.pixelId);
  } catch { /* tracking must never break the app */ }
}

/** Tell X an account was just created. */
export async function trackSignup() {
  try {
    if (ownerDevice() || consent() !== 'yes' || !fromX()) return;
    const cfg = await trackingConfig();
    if (!cfg) return;
    loadPixel(cfg.pixelId);
    window.twq('event', cfg.signupEvent, {});
  } catch { /* ignore */ }
}
