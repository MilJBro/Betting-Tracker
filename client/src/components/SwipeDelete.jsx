import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';

const BIN_W = 72;
const ACT_W = 64;       // each of the W / L buttons
const LEFT_W = ACT_W * 2;
// Only one row is open at a time: opening one tells the others to slide shut.
const subs = new Set();
let openKey = null;
const setOpenKey = (k) => { openKey = k; subs.forEach((fn) => fn(k)); };

// Wrap a list row so it can be swiped. Left reveals a bin; if `onSettle` is given, right reveals W and L
// buttons for a quick Won / Lost. Tapping a button calls onDelete / onSettle('won' | 'lost').
// (Original description follows.) Wrap a list row so it can be swiped left to reveal a bin. Tapping the bin calls onDelete (the page
// asks "Delete this bet?" before anything is removed). A swipe never counts as a tap on the row, and
// tapping an open row just closes it. `solid` gives the row its own background so the bin stays hidden.
export default function SwipeDelete({ onDelete, onSettle, children, disabled = false, solid = false, radius = 0, label = 'Delete' }) {
  const key = useRef(Math.random().toString(36).slice(2)).current;
  const [x, setX] = useState(0);
  const [drag, setDrag] = useState(false);
  const g = useRef(null);
  const moved = useRef(false);
  const xRef = useRef(0);
  xRef.current = x;
  const side = useRef(null); // which side is open: 'left' (W / L) or 'right' (bin)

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
    g.current = { x: p.clientX, y: p.clientY, base: openKey === key ? (side.current === 'left' ? LEFT_W : -BIN_W) : 0, on: false };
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
    const max = onSettle ? LEFT_W : 0; // without W / L there's nothing on the left, so only a little give
    setX(next > max ? max + (next - max) * 0.2 : next < -BIN_W ? -BIN_W + (next + BIN_W) * 0.25 : next);
  };
  const end = () => {
    const s = g.current; g.current = null;
    if (!s || !s.on) return;
    setDrag(false);
    const cur = xRef.current;
    const toLeft = !!onSettle && cur > LEFT_W * 0.45;
    const toRight = cur < -BIN_W * 0.45;
    side.current = toLeft ? 'left' : toRight ? 'right' : null;
    setX(toLeft ? LEFT_W : toRight ? -BIN_W : 0);
    setOpenKey(toLeft || toRight ? key : null);
  };
  // A swipe isn't a tap; tapping an open row only closes it.
  const clickCapture = (e) => {
    if (e.target.closest?.('.swd-bin, .swd-act')) return; // these are real buttons
    if (moved.current) { moved.current = false; e.stopPropagation(); e.preventDefault(); return; }
    if (Math.abs(xRef.current) > 4) { e.stopPropagation(); e.preventDefault(); setOpenKey(null); setX(0); }
  };

  return (
    <div className={'swd' + (solid ? ' solid' : '')} data-swd={key} data-swd-settle={onSettle ? '1' : undefined} style={{ '--swd-r': `${radius}px` }}
      onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end} onClickCapture={clickCapture}>
 {onSettle && (
        <div className="swd-acts" style={{ opacity: Math.min(1, x / 26), pointerEvents: x > LEFT_W * 0.5 ? 'auto' : 'none' }}>
          <button type="button" className="swd-act won" aria-label="Mark won" tabIndex={x > 4 ? 0 : -1} onClick={() => { setOpenKey(null); setX(0); onSettle('won'); }}>W</button>
          <button type="button" className="swd-act lost" aria-label="Mark lost" tabIndex={x > 4 ? 0 : -1} onClick={() => { setOpenKey(null); setX(0); onSettle('lost'); }}>L</button>
        </div>
      )}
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
