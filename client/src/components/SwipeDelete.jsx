import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';

const BIN = 46;                       // diameter of the round bin button
const ACT = 34;                       // diameter of the round W and L buttons
const GAP = 8;
const BIN_W = BIN + 26;               // room revealed on the right for the bin
const LEFT_W = ACT * 2 + GAP + 28;    // room revealed on the left for W and L
const FLICK = 0.6;                    // px per ms: a quick flick opens or closes a row even if it didn't travel far

// Only one row is open at a time: opening one tells the others to slide shut.
const subs = new Set();
let openKey = null;
const setOpenKey = (k) => { openKey = k; subs.forEach((fn) => fn(k)); };
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Wrap a list row so it can be swiped. Left reveals a round bin button; if `onSettle` is given, right
// reveals round W and L buttons for a quick Won / Lost. The row follows your thumb 1:1, the buttons
// grow in as you pull, and it eases into place on release. A swipe is never a tap on the row, and
// tapping an open row only closes it. `solid` gives the row its own background so the buttons stay hidden.
export default function SwipeDelete({ onDelete, onSettle, children, disabled = false, solid = false, radius = 0, label = 'Delete' }) {
  const key = useRef(Math.random().toString(36).slice(2)).current;
  const root = useRef(null);
  const fg = useRef(null);
  const x = useRef(0);
  const g = useRef(null);
  const moved = useRef(false);
  const [side, setSide] = useState(null); // 'left' (W / L) | 'right' (bin) | null — which is open at rest

  // Move the row and let the buttons follow by progress, all straight on the elements (no re-render).
  const draw = (nx, animate) => {
    x.current = nx;
    const f = fg.current, r = root.current;
    if (!f || !r) return;
    r.classList.toggle('swd-anim', !!animate);
    r.classList.toggle('swd-drag', !animate);
    f.style.transform = nx ? `translate3d(${nx}px,0,0)` : '';
    r.style.setProperty('--pl', clamp01(nx / LEFT_W).toFixed(3));
    r.style.setProperty('--pr', clamp01(-nx / BIN_W).toFixed(3));
  };
  const rest = (to, animate = true) => {
    const s = to === 'left' ? 'left' : to === 'right' ? 'right' : null;
    draw(s === 'left' ? LEFT_W : s === 'right' ? -BIN_W : 0, animate);
    setSide(s);
    setOpenKey(s ? key : null);
  };

  // Close when another row opens, or when anything else on the page is touched.
  useEffect(() => {
    const on = (k) => { if (k !== key && !g.current && x.current !== 0) { draw(0, true); setSide(null); } };
    subs.add(on);
    const away = (e) => {
      if (openKey === key && !e.target.closest?.(`[data-swd="${key}"]`)) rest(null);
    };
    document.addEventListener('touchstart', away, { passive: true });
    return () => { subs.delete(on); document.removeEventListener('touchstart', away); if (openKey === key) openKey = null; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (disabled) return children;

  const start = (e) => {
    const p = e.touches[0];
    g.current = { x: p.clientX, y: p.clientY, t: Date.now(), base: x.current, on: false };
    moved.current = false;
  };
  const move = (e) => {
    const s = g.current; if (!s) return;
    const p = e.touches[0];
    const dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { g.current = null; return; } // scrolling the page
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;                  // not clearly sideways yet
      s.on = true; s.x += dx > 0 ? 12 : -12; // start from where the swipe was recognised, so the row doesn't jump
      // One swipe stays on one side: a row that's open can only be pulled back, and a closed row goes the way
      // you first pulled it. It can never fly across to the other side.
      s.dir = s.base > 0 ? 'left' : s.base < 0 ? 'right' : dx > 0 ? 'left' : 'right';
      setOpenKey(key);
    }
    moved.current = true;
    const raw = s.base + (p.clientX - s.x);
    let next;
    if (s.dir === 'left') {
      const max = onSettle ? LEFT_W : 0;
      next = raw > max ? max + (raw - max) * 0.18 : raw < 0 ? raw * 0.12 : raw;  // a touch of give at both ends
    } else {
      next = raw < -BIN_W ? -BIN_W + (raw + BIN_W) * 0.22 : raw > 0 ? raw * 0.12 : raw;
    }
    draw(next, false);
  };
  const end = (e) => {
    const s = g.current; g.current = null;
    if (!s || !s.on) return;
    const cur = x.current;
    const t = e.changedTouches?.[0];
    const v = t ? (t.clientX - s.x) / Math.max(1, Date.now() - s.t) : 0; // px/ms, + = rightward
    const wasOpen = s.base !== 0;
    // It takes a decent pull to open, and a row that's already open stays open unless you clearly pull it back.
    const need = wasOpen ? 0.65 : 0.5;
    let to = null;
    if (s.dir === 'left' && onSettle) {
      if (cur > LEFT_W * need || (v > FLICK && cur > 16)) to = 'left';
    } else if (s.dir === 'right') {
      if (-cur > BIN_W * need || (v < -FLICK && cur < -16)) to = 'right';
    }
    // A flick back towards the edge closes it whatever the distance.
    if (wasOpen && ((s.dir === 'left' && v < -FLICK) || (s.dir === 'right' && v > FLICK))) to = null;
    rest(to);
  };
  // A swipe isn't a tap; tapping an open row only closes it.
  const clickCapture = (e) => {
    if (e.target.closest?.('.swd-bin, .swd-act')) return; // these are real buttons
    if (moved.current) { moved.current = false; e.stopPropagation(); e.preventDefault(); return; }
    if (Math.abs(x.current) > 4) { e.stopPropagation(); e.preventDefault(); rest(null); }
  };

  return (
    <div ref={root} className={'swd' + (solid ? ' solid' : '')} data-swd={key} data-side={side || undefined}
      data-swd-settle={onSettle ? '1' : undefined} style={{ '--swd-r': `${radius}px`, '--pl': 0, '--pr': 0 }}
      onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end} onClickCapture={clickCapture}>
      {onSettle && (
        <div className="swd-acts" aria-hidden={side !== 'left'}>
          <button type="button" className="swd-act won" aria-label="Mark won" tabIndex={side === 'left' ? 0 : -1}
            onClick={() => { rest(null); onSettle('won'); }}>W</button>
          <button type="button" className="swd-act lost" aria-label="Mark lost" tabIndex={side === 'left' ? 0 : -1}
            onClick={() => { rest(null); onSettle('lost'); }}>L</button>
        </div>
      )}
      <button type="button" className="swd-bin" aria-label={label} tabIndex={side === 'right' ? 0 : -1}
        onClick={() => { rest(null); onDelete(); }}>
        <Icon name="trash" size={20} />
      </button>
      <div ref={fg} className="swd-fg">{children}</div>
    </div>
  );
}
