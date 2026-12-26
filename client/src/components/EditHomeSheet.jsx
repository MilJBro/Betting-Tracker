import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';
import { WIDGET_CATALOG, moveWidget } from '../dashWidgets.js';

// "Edit your home": switch each section of the home screen on or off, and move it up or down.
export default function EditHomeSheet({ widgets, onChange, onChooseTiles, onClose }) {
  const meta = (k) => WIDGET_CATALOG.find((w) => w.key === k);
  const toggle = (i) => onChange(widgets.map((w, j) => (j === i ? { ...w, enabled: !w.enabled } : w)));
  return createPortal(
    <div className="modal-overlay" onMouseDown={onClose}>
      <div className="modal eh-sheet" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Edit your home">
        <div className="row spread" style={{ marginBottom: 4 }}>
          <h2 style={{ margin: 0, fontSize: 20 }}>Edit your home</h2>
          <button type="button" className="btn-ghost btn-sm" onClick={onClose}>Done</button>
        </div>
        <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>Show or hide each section, and move it up or down. It saves as you go.</p>
        <div className="eh-list">
          {widgets.map((w, i) => {
            const m = meta(w.key);
            if (!m) return null;
            return (
              <div key={w.key} className={'eh-row' + (w.enabled ? '' : ' eh-off')}>
                <span className="di-ic"><Icon name={m.icon} size={17} /></span>
                <span className="eh-main">
                  <span className="eh-name">{m.label}</span>
                  <span className="eh-desc">{m.desc}{w.key === 'tiles' && w.enabled && <> · <button type="button" className="st-never" onClick={onChooseTiles}>Choose which</button></>}</span>
                </span>
                <span className="eh-move">
                  <button type="button" className="eh-arrow" onClick={() => onChange(moveWidget(widgets, i, -1))} disabled={i === 0} aria-label={`Move ${m.label} up`}><Icon name="chevron" size={15} className="eh-up" /></button>
                  <button type="button" className="eh-arrow" onClick={() => onChange(moveWidget(widgets, i, 1))} disabled={i === widgets.length - 1} aria-label={`Move ${m.label} down`}><Icon name="chevron" size={15} /></button>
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
