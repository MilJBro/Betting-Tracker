import { isIOS, isStandalone } from './pwa.js';

// The installed iPhone app sometimes gets a layout viewport (what `bottom: 0`,
// `100vh` and `innerHeight` measure) that doesn't match the real screen: too
// tall, so the bottom tab bar falls off the screen, or too short, leaving a gap
// under it. There the real visible height is simply the screen's height, so we
// use that and publish two numbers for the CSS:
//   --app-h   the true visible height of the app
//   --vp-gap  how far the layout viewport's bottom is from the true bottom
// Bottom-pinned things (tab bar, sheets, toasts) add --vp-gap to their offset.
// Everywhere else (browsers, desktop) --app-h is just innerHeight and the gap is 0.
export function setupViewportFix() {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;
  const pinned = isIOS() && isStandalone();
  if (pinned) root.classList.add('ios-standalone');

  const trueHeight = () => {
    if (!pinned) return window.innerHeight;
    const portrait = window.matchMedia('(orientation: portrait)').matches;
    const long = Math.max(screen.width, screen.height);
    const short = Math.min(screen.width, screen.height);
    return portrait ? long : short;
  };

  const fix = () => {
    try {
      // Only the signed-in app (a pinned, non-scrolling shell) is nudged back to the top.
      // Long pages (landing, sign-up, blog) scroll normally and must never be yanked.
      if (document.body.classList.contains('app-view')) {
        window.scrollTo(0, 0);
        root.scrollTop = 0;
        document.body.scrollTop = 0;
      }
      const h = trueHeight();
      if (h > 200) {
        root.style.setProperty('--app-h', `${h}px`);
        root.style.setProperty('--vp-gap', pinned ? `${window.innerHeight - h}px` : '0px');
      }
      void root.offsetHeight; // force a layout pass
    } catch {}
  };

  // iOS settles the viewport for up to a second after launching or resuming.
  let timers = [];
  const settle = () => {
    timers.forEach(clearTimeout);
    fix();
    timers = [60, 200, 500, 1000, 2000].map((ms) => setTimeout(fix, ms));
  };

  settle();
  window.addEventListener('resize', fix);
  window.addEventListener('orientationchange', settle);
  window.addEventListener('pageshow', settle);
  window.addEventListener('focus', settle);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') settle();
  });
}
