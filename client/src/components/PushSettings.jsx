import { useEffect, useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import Toggle from './Toggle.jsx';
import { pushSupported, needsInstall, pushState, enablePush, disablePush, sendTestPush } from '../push.js';

// You → Notifications: a nudge on this device when bets have been open a while.
export default function PushSettings() {
  const toast = useToast();
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => pushState().then(setSt).catch(() => setSt({ permission: 'unsupported', subscribed: false }));
  useEffect(() => { load(); }, []);

  if (needsInstall()) {
    return <div className="muted" style={{ fontSize: 13 }}>To get notifications on iPhone, add Betbooks to your Home Screen first (Share → Add to Home Screen), then open it from there and come back here.</div>;
  }
  if (!pushSupported() || st?.permission === 'unsupported') {
    return <div className="muted" style={{ fontSize: 13 }}>This browser can’t show notifications. On Android use Chrome; on iPhone use the Home Screen app.</div>;
  }
  if (!st) return <div className="muted" style={{ fontSize: 13 }}>Loading…</div>;

  async function toggle(on) {
    setBusy(true);
    try {
      if (on) { await enablePush(); toast('Notifications are on', 'success'); }
      else { await disablePush(); toast('Notifications are off'); }
    } catch (e) { toast(e.message, 'error'); }
    await load();
    setBusy(false);
  }
  async function test() {
    try { await sendTestPush(); toast('Sent. It should arrive in a moment.', 'success'); }
    catch (e) { toast(e.message, 'error'); }
  }

  return (
    <div style={{ display: 'grid', gap: 10, opacity: busy ? 0.6 : 1 }}>
      <Toggle
        label="Settle reminders"
        description="A daily nudge if you have bets that are still open. Never overnight."
        checked={st.subscribed && st.permission === 'granted'}
        onChange={toggle}
      />
      {st.permission === 'denied' && (
        <div className="muted" style={{ fontSize: 12.5 }}>Notifications are blocked for Betbooks on this device. Allow them in your phone’s settings, then switch this on.</div>
      )}
      {st.subscribed && <button type="button" className="btn-ghost btn-sm" onClick={test}>Send me a test notification</button>}
    </div>
  );
}
