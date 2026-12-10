import { useEffect, useRef } from 'react';

const THRESHOLD = 60;   // how far the page has to be pulled down for letting go to refresh
const HOLD = 56;        // where the page rests while it refreshes
const MIN_SPIN_MS = 650; // always show the spinner for a moment so a fast refresh doesn't flicker

// Pull down from the top of a page to refresh it. The page itself follows your thumb (with a
// rubber-band feel) and a circle fills in the gap above it; let go past the line and the page settles
// while it refreshes, then glides back up. Everything is moved directly (no re-rendering) so it stays
// smooth. Only starts when the page is scrolled to the very top, and never from a menu, sheet or text field.
export default function PullToRefresh({ onRefresh }) {
  const ind = useRef(null);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  useEffect(() => {
    const el = ind.current;
    let g = null;          // the gesture in progress
    let refreshing = false;
    let barBottom = 64;

    const draw = (y, animate) => {
      const main = g?.main || document.querySelector('.main');
      const t = animate ? 'transform .32s cubic-bezier(.2,.8,.2,1)' : 'none';
      if (main) { main.style.transition = t; main.style.transform = y > 0.5 ? `translate3d(0,${y}px,0)` : ''; }
      const p = Math.min(1, y / THRESHOLD);
      el.style.transition = animate ? 'transform .32s cubic-bezier(.2,.8,.2,1), opacity .2s ease' : 'none';
      el.style.opacity = refreshing ? '1' : String(Math.min(1, y / 36));
      el.style.transform = `translate3d(-50%, ${barBottom + y / 2 - 19}px, 0) scale(${0.55 + 0.45 * p})`;
      el.firstChild.style.transform = refreshing ? '' : `rotate(${p * 180}deg)`;
    };

    const settle = (done) => {
      draw(0, true);
      setTimeout(() => {
        if (el) { el.style.opacity = '0'; }
        const main = document.querySelector('.main');
        if (main) { main.style.transition = ''; }
        done?.();
      }, 340);
    };

    const onStart = (e) => {
      g = null;
      if (refreshing || e.touches.length !== 1) return;
      const t = e.target;
      const main = t.closest?.('.main');
      if (!main || t.closest('.modal-overlay, .drawer-overlay, input, textarea, select, .recharts-wrapper') || main.scrollTop > 0) return;
      barBottom = document.querySelector('.tracker-bar')?.getBoundingClientRect().bottom ?? 56;
      g = { main, x: e.touches[0].clientX, y: e.touches[0].clientY, pull: 0, on: false };
    };
    const onMove = (e) => {
      if (!g) return;
      const dy = e.touches[0].clientY - g.y;
      const dx = e.touches[0].clientX - g.x;
      if (!g.on) {
        if (Math.abs(dx) > Math.abs(dy) || dy < -4) { g = null; return; } // sideways or upward: not a pull
        if (dy < 8) return;
        g.on = true;
      }
      if (g.main.scrollTop > 0 || dy <= 0) { draw(0, false); g.on = false; g = null; return; }
      if (e.cancelable) e.preventDefault(); // stop the browser's own bounce fighting ours
      g.pull = 130 * (1 - Math.exp(-dy / 260)); // rubber band: easier at first, tougher further down
      draw(g.pull, false);
    };
    const onEnd = () => {
      const s = g; g = null;
      if (!s || !s.on) return;
      if (s.pull < THRESHOLD) { settle(); return; }
      refreshing = true;
      el.firstChild.style.transform = '';
      el.classList.add('spinning');
      g = { main: s.main };
      draw(HOLD, true);
      g = null;
      const started = Date.now();
      Promise.resolve()
        .then(() => refreshRef.current())
        .catch(() => {})
        .then(() => new Promise((r) => setTimeout(r, Math.max(0, MIN_SPIN_MS - (Date.now() - started)))))
        .then(() => {
          refreshing = false;
          el.classList.remove('spinning');
          settle();
        });
    };
    const onCancel = () => { if (g?.on) settle(); g = null; };

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onCancel);
    };
  }, []);

  return (
    <div className="ptr" ref={ind} role="status" aria-label="Refreshing" style={{ opacity: 0 }}>
      <svg className="ptr-arrow" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
      <span className="ptr-spin" />
    </div>
  );
}
