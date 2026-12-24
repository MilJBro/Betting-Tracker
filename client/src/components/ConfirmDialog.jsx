import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';

// A centred in-app "are you sure?" (native confirm() is unreliable in an installed iPhone app).
export default function ConfirmDialog({ title, text, confirmLabel = 'Delete', busyLabel = 'Deleting…', icon = 'trash', busy = false, onConfirm, onCancel }) {
  return createPortal(
    <div className="modal-overlay" style={{ zIndex: 90, alignItems: 'center' }} onMouseDown={() => !busy && onCancel()}>
      <div className="modal tracker-confirm" role="alertdialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <div className="tc-ic"><Icon name={icon} size={24} /></div>
        <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>{title}</h2>
        {text && <p className="muted" style={{ margin: '0 auto', fontSize: 14, lineHeight: 1.5 }}>{text}</p>}
        <div className="row" style={{ gap: 10, marginTop: 20 }}>
          <button type="button" className="btn-ghost" style={{ flex: 1 }} onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="btn-danger" style={{ flex: 1 }} onClick={onConfirm} disabled={busy}>{busy ? busyLabel : confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
