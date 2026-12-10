import { useEffect, useRef, useState } from 'react';

const THRESHOLD = 64; // how far (after damping) you have to pull before letting go refreshes

// Pull down from the top of a page to refresh it, like any other phone app. Only starts when the page's
// own scroll is at the very top, and never from inside the menu, a sheet or a text field.
export default function PullToRefresh({ onRefresh, busy }) {
  const [pull, setPull] = useState(0);
  const [top, setTop] = useState(70);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;
  const st = useRef({ y0: null, x0: 0, sc: null, pull: 0 });

  useEffect(() => {
    const reset = () => { st.current.y0 = null; st.current.pull = 0; setPull(0); };
    const onStart = (e) => {
      if (e.touches.length !== 1) return reset();
      const t = e.target;
      const sc = t.closest?.('.main');
      if (!sc || t.closest('.modal-overlay, .drawer-overlay, input, textarea, select, .recharts-wrapper') || sc.scrollTop > 0) return reset();
      const bar = document.querySelector('.tracker-bar');
      setTop((bar ? bar.getBoundingClientRect().bottom : 56) + 8);
      st.current = { y0: e.touches[0].clientY, x0: e.touches[0].clientX, sc, pull: 0 };
    };
    const onMove = (e) => {
      const s = st.current;
      if (s.y0 == null) return;
      const dy = e.touches[0].clientY - s.y0;
      const dx = e.touches[0].clientX - s.x0;
      if (Math.abs(dx) > Math.abs(dy) || dy <= 0 || s.sc.scrollTop > 0) { if (s.pull) reset(); else s.y0 = null; return; }
      s.pull = Math.min(110, dy * 0.5);
      setPull(s.pull);
    };
    const onEnd = () => {
      const s = st.current;
      if (s.y0 == null) return;
      const fire = s.pull >= THRESHOLD;
      reset();
      if (fire) refreshRef.current();
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', reset, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', reset);
    };
  }, []);

  if (!pull && !busy) return null;
  const ready = pull >= THRESHOLD;
  const y = busy ? 0 : pull - 36;
  return (
    <div className="ptr" style={{ top, transform: `translate(-50%, ${y}px)`, opacity: busy ? 1 : Math.min(1, pull / 40) }} role="status" aria-label={busy ? 'Refreshing' : 'Pull to refresh'}>
      {busy
        ? <span className="ptr-spin" />
        : <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ transform: `rotate(${ready ? 180 : 0}deg)`, transition: 'transform .15s' }}><path d="M12 5v14M6 13l6 6 6-6" /></svg>}
    </div>
  );
}
