// iOS sometimes brings the installed (home-screen) app back from the
// background with its page nudged down and its height stale, which pushes the
// bottom tab bar off the screen. On every return to the app we pin the page back
// to the top and re-measure the real visible height (into --app-h, which the
// phone layout uses), a few times because iOS settles the viewport over ~half a
// second after resuming.
export function setupViewportFix() {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;

  const fix = () => {
    try {
      window.scrollTo(0, 0);
      root.scrollTop = 0;
      document.body.scrollTop = 0;
      const h = window.innerHeight;
      if (h > 200) root.style.setProperty('--app-h', `${h}px`);
      void root.offsetHeight; // force a layout pass
    } catch {}
  };

  let timers = [];
  const settle = () => {
    timers.forEach(clearTimeout);
    fix();
    timers = [60, 200, 500, 1000].map((ms) => setTimeout(fix, ms));
  };

  fix();
  window.addEventListener('resize', fix);
  window.addEventListener('orientationchange', settle);
  window.addEventListener('pageshow', settle);
  window.addEventListener('focus', settle);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') settle();
  });
}
