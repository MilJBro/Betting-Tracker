import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';

const BIN_W = 72;
// Only one row is open at a time: opening one tells the others to slide shut.
const subs = new Set();
let openKey = null;
const setOpenKey = (k) => { openKey = k; subs.forEach((fn) => fn(k)); };

// Wrap a list row so it can be swiped left to reveal a bin. Tapping the bin calls onDelete (the page
// asks "Delete this bet?" before anything is removed). A swipe never counts as a tap on the row, and
// tapping an open row just closes it. `solid` gives the row its own background so the bin stays hidden.
export default function SwipeDelete({ onDelete, children, disabled = false, solid = false, radius = 0, label = 'Delete' }) {
  const key = useRef(Math.random().toString(36).slice(2)).current;
  const [x, setX] = useState(0);
  const [drag, setDrag] = useState(false);
  const g = useRef(null);
  const moved = useRef(false);
  const xRef = useRef(0);
  xRef.current = x;

  // Close when another row opens, or when anything else on the page is touched.
  useEffect(() => {
    const on = (k) => { if (k !== key && !g.current) setX(0); };
    subs.add(on);
    const away = (e) => {
      if (openKey === key && !e.target.closest?.(`[data-swd="${key}"]`)) { setOpenKey(null); setX(0); }
    };
    document.addEventListener('touchstart', away, { passive: true });
    return () => { subs.delete(on); document.removeEventListener('touchstart', away); if (openKey === key) openKey = null; };
  }, [key]);

  if (disabled) return children;

  const start = (e) => {
    const p = e.touches[0];
    g.current = { x: p.clientX, y: p.clientY, base: openKey === key ? -BIN_W : 0, on: false };
    moved.current = false;
  };
  const move = (e) => {
    const s = g.current; if (!s) return;
    const p = e.touches[0];
    const dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { g.current = null; return; } // scrolling the page
      if (Math.abs(dx) < 8) return;
      s.on = true; setDrag(true); setOpenKey(key);
    }
    moved.current = true;
    const next = s.base + dx;
    setX(next > 0 ? next * 0.2 : next < -BIN_W ? -BIN_W + (next + BIN_W) * 0.25 : next);
  };
  const end = () => {
    const s = g.current; g.current = null;
    if (!s || !s.on) return;
    setDrag(false);
    const open = xRef.current < -BIN_W * 0.45;
    setX(open ? -BIN_W : 0);
    setOpenKey(open ? key : null);
  };
  // A swipe isn't a tap; tapping an open row only closes it.
  const clickCapture = (e) => {
    if (e.target.closest?.('.swd-bin')) return; // the bin itself is a real button
    if (moved.current) { moved.current = false; e.stopPropagation(); e.preventDefault(); return; }
    if (xRef.current < -4) { e.stopPropagation(); e.preventDefault(); setOpenKey(null); setX(0); }
  };

  return (
    <div className={'swd' + (solid ? ' solid' : '')} data-swd={key} style={{ '--swd-r': `${radius}px` }}
      onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end} onClickCapture={clickCapture}>
      <button type="button" className="swd-bin" aria-label={label} tabIndex={x < -4 ? 0 : -1}
        style={{ opacity: Math.min(1, -x / 26), pointerEvents: x < -BIN_W * 0.5 ? 'auto' : 'none' }}
        onClick={() => { setOpenKey(null); setX(0); onDelete(); }}>
        <Icon name="trash" size={20} />
      </button>
      <div className="swd-fg" style={{ transform: x ? `translateX(${x}px)` : undefined, transition: drag ? 'none' : 'transform .26s cubic-bezier(.2,.8,.2,1)' }}>
        {children}
      </div>
    </div>
  );
}
