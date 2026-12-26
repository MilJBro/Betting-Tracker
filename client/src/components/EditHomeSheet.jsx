import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';
import { WIDGET_CATALOG, moveWidget, arrayMove, slotFor } from '../dashWidgets.js';

// "Edit your home": switch each section of the home screen on or off, and drag it into the order you want.
// (The hidden up/down buttons are for keyboards and screen readers.)
export default function EditHomeSheet({ widgets, onChange, onChooseTiles, onClose }) {
  const meta = (k) => WIDGET_CATALOG.find((w) => w.key === k);
  const toggle = (i) => onChange(widgets.map((w, j) => (j === i ? { ...w, enabled: !w.enabled } : w)));

  const rows = useRef({});     // each row's element, by widget key
  const geo = useRef(null);    // where every row was when the drag began
  const [drag, setDrag] = useState(null); // { from, to, dy } while a row is being dragged

  function start(e, i) {
    e.preventDefault();
    const rects = widgets.map((w) => { const r = rows.current[w.key].getBoundingClientRect(); return { top: r.top, height: r.height }; });
    geo.current = { rects, y0: e.clientY, from: i };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ from: i, to: i, dy: 0 });
  }
  function move(e) {
    const g = geo.current;
    if (!g) return;
    const r = g.rects[g.from];
    const last = g.rects[g.rects.length - 1];
    const raw = e.clientY - g.y0;
    // The row can't be drawn outside the list, but the slot is worked out from where the finger really is, so
    // dragging past the first or last row still lands in the first or last slot.
    const dy = Math.max(g.rects[0].top - r.top, Math.min(last.top + last.height - (r.top + r.height), raw));
    setDrag({ from: g.from, dy, to: slotFor(g.rects, g.from, raw) });
  }
  function end() {
    const g = geo.current;
    geo.current = null;
    if (g && drag && drag.to !== drag.from) onChange(arrayMove(widgets, drag.from, drag.to));
    setDrag(null);
  }

  // While dragging, the rows between the old and new slot step aside by the dragged row's height.
  const shiftOf = (j) => {
    if (!drag || j === drag.from) return 0;
    const h = geo.current?.rects[drag.from]?.height || 0;
    if (drag.to > drag.from && j > drag.from && j <= drag.to) return -h;
    if (drag.to < drag.from && j >= drag.to && j < drag.from) return h;
    return 0;
  };

  return createPortal(
    <div className="modal-overlay" onMouseDown={onClose}>
      <div className="modal eh-sheet" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Edit your home">
        <div className="row spread" style={{ marginBottom: 4 }}>
          <h2 style={{ margin: 0, fontSize: 20 }}>Edit your home</h2>
          <button type="button" className="btn-ghost btn-sm" onClick={onClose}>Done</button>
        </div>
        <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>Drag a section by its handle to move it, and use the switch to show or hide it. It saves as you go.</p>
        <div className={'eh-list' + (drag ? ' eh-dragging' : '')}>
          {widgets.map((w, i) => {
            const m = meta(w.key);
            if (!m) return null;
            const lifted = drag && drag.from === i;
            const style = lifted ? { transform: `translateY(${drag.dy}px)` } : drag ? { transform: `translateY(${shiftOf(i)}px)` } : undefined;
            return (
              <div key={w.key} ref={(el) => { rows.current[w.key] = el; }} style={style}
                className={'eh-row' + (w.enabled ? '' : ' eh-off') + (lifted ? ' eh-lifted' : '')}>
                <span className="di-ic"><Icon name={m.icon} size={17} /></span>
                <span className="eh-main">
                  <span className="eh-name">{m.label}</span>
                  <span className="eh-desc">{m.desc}{w.key === 'tiles' && w.enabled && <> · <button type="button" className="st-never" onClick={onChooseTiles}>Choose which</button></>}</span>
                </span>
                <button type="button" className="eh-grip" aria-label={`Drag ${m.label} to move it`}
                  onPointerDown={(e) => start(e, i)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
                  <Icon name="grip" size={20} />
                </button>
                <span className="eh-sr">
                  <button type="button" onClick={() => onChange(moveWidget(widgets, i, -1))} disabled={i === 0}>Move {m.label} up</button>
                  <button type="button" onClick={() => onChange(moveWidget(widgets, i, 1))} disabled={i === widgets.length - 1}>Move {m.label} down</button>
                </span>
                <label className="switch"><input type="checkbox" checked={w.enabled} onChange={() => toggle(i)} aria-label={`Show ${m.label}`} /><span className="slider" /></label>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
}
