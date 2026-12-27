import { useState } from 'react';
import { api } from '../api.js';
import { setCached } from '../dataCache.js';
import { usePlan } from '../usePlan.js';
import { useToast } from '../context/ToastContext.jsx';
import Icon from './Icon.jsx';
import Toggle from './Toggle.jsx';

// Owner only: switch your own account between Pro and "what a free user sees". The server then treats you as free for real
// (limits, locks, upgrade prompts). The page reloads afterwards so every screen picks the change up at once.
export function usePreviewSwitch() {
  const { ent } = usePlan();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const on = !!ent?.preview;
  async function set(free) {
    setBusy(true);
    try {
      const e = await api.post('/plan/preview', { free });
      setCached('plan', e);
      window.location.reload();
    } catch (err) {
      toast(err.message || 'Couldn’t switch just now.', 'error');
      setBusy(false);
    }
  }
  return { on, busy, set };
}

// The switch on the Account page.
export function PreviewToggle() {
  const { on, busy, set } = usePreviewSwitch();
  return (
    <Toggle
      label="Preview as a free user"
      description={busy ? 'Switching…' : 'See exactly what a free account sees: the limits, the locked stats and the upgrade prompts. Switch it off to get Pro back.'}
      checked={on}
      onChange={(v) => !busy && set(v)}
    />
  );
}

// A one-tap row for the side menu.
export function PreviewMenuRow() {
  const { on, busy, set } = usePreviewSwitch();
  return (
    <div className="drawer-item sm-preview" role="group" aria-label="Preview as a free user">
      <span className="di-ic"><Icon name="eye" size={18} /></span>
      <span className="di-main"><span className="di-name">View as a free user</span><span className="di-sub">{busy ? 'Switching…' : on ? 'On: seeing the free plan' : 'Off: you have Pro'}</span></span>
      <label className="switch"><input type="checkbox" checked={on} disabled={busy} onChange={(e) => set(e.target.checked)} aria-label="View as a free user" /><span className="slider" /></label>
    </div>
  );
}

// A bar across the app while the preview is on, so it can never be forgotten.
export function PreviewBar() {
  const { on, busy, set } = usePreviewSwitch();
  if (!on) return null;
  return (
    <div className="preview-bar" role="status">
      <span>You’re previewing the <strong>free plan</strong>.</span>
      <button type="button" onClick={() => set(false)} disabled={busy}>{busy ? 'Switching…' : 'Switch back to Pro'}</button>
    </div>
  );
}
