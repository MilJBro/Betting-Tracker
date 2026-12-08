import { isIOS, isStandalone } from './pwa.js';

// The installed iPhone app sometimes gets a layout viewport (what `bottom: 0`, `100vh` and
// `innerHeight` measure) that doesn't match the real screen. That only happens when the app
// runs with a see-through status bar (content under it, so the top safe-area inset is > 0):
// then the real visible height is the screen's height, not what the page reports. We publish
//   --app-h   the true visible height of the app
//   --vp-gap  how far the layout viewport's bottom is from the true bottom
// and bottom-pinned things (tab bar, sheets, toasts) add --vp-gap to their offset.
// With a solid status bar (the top inset is 0) the page reports the right height, and
// everywhere else (browsers, desktop) --app-h is just innerHeight and the gap is 0.
export function setupViewportFix() {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;

  // How far content extends under the status bar, in px (0 for a solid status bar / browsers).
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;padding-top:env(safe-area-inset-top)';
  document.body.appendChild(probe);
  const topInset = () => parseFloat(getComputedStyle(probe).paddingTop) || 0;

  const fix = () => {
    try {
      // Only the signed-in app (a pinned, non-scrolling shell) is nudged back to the top.
      // Long pages (landing, sign-up, blog) scroll normally and must never be yanked.
      if (document.body.classList.contains('app-view')) {
        window.scrollTo(0, 0);
        root.scrollTop = 0;
        document.body.scrollTop = 0;
      }
      const pinned = isIOS() && isStandalone() && topInset() > 0;
      root.classList.toggle('ios-standalone', pinned);
      let h = window.innerHeight;
      if (pinned) {
        const portrait = window.matchMedia('(orientation: portrait)').matches;
        const long = Math.max(screen.width, screen.height);
        const short = Math.min(screen.width, screen.height);
        h = portrait ? long : short;
      }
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
