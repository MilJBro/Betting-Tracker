import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../context/ToastContext.jsx';
import Toggle from './Toggle.jsx';

const when = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

// You → Telegram: connect the Betbooks bot, and see the tips you didn't answer.
export default function TelegramSettings({ onChange }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [st, setSt] = useState(null);
  const [url, setUrl] = useState('');
  const [missed, setMissed] = useState([]);

  const load = () => api.get('/telegram/status').then((d) => { setSt(d); onChange?.(d); return d; }).catch(() => null);
  useEffect(() => { load(); }, []);

  // Not connected: get a one-time link ready (so the button is a plain link a phone will
  // open), and check every few seconds for the connection to land.
  useEffect(() => {
    if (!st?.enabled || st.linked) return undefined;
    let off = false;
    api.post('/telegram/link').then((d) => { if (!off) setUrl(d.url); }).catch(() => {});
    const t = setInterval(load, 3000);
    return () => { off = true; clearInterval(t); };
  }, [st?.enabled, st?.linked]);

  useEffect(() => {
    if (st?.linked) api.get('/telegram/missed').then((d) => setMissed(d.missed)).catch(() => {});
  }, [st?.linked]);

  async function disconnect() {
    try { await api.post('/telegram/unlink'); await load(); toast('Telegram disconnected'); }
    catch (e) { toast(e.message, 'error'); }
  }
  async function setReminders(on) {
    setSt((x) => ({ ...x, reminders: on }));
    try { await api.post('/telegram/reminders', { on }); }
    catch (e) { setSt((x) => ({ ...x, reminders: !on })); toast(e.message, 'error'); }
  }
  async function setAuto(on) {
    setSt((x) => ({ ...x, autoAdd: on }));
    try { await api.post('/telegram/auto', { on }); }
    catch (e) { setSt((x) => ({ ...x, autoAdd: !on })); toast(e.message, 'error'); }
  }
  async function dismiss(id) {
    setMissed((l) => l.filter((m) => m.id !== id));
    api.del(`/telegram/missed/${id}`).then(load).catch(() => {});
  }

  if (!st) return <p className="muted" style={{ margin: 0 }}>Loading…</p>;
  if (!st.enabled) return <p className="muted" style={{ margin: 0 }}>Telegram isn’t available yet.</p>;

  // Free accounts get a monthly allowance of tip reads; show where they stand.
  const a = st.allowance;
  const allowance = a && !a.unlimited ? (
    <div className="tg-allowance">
      <span><b>{a.remaining}</b> of {a.limit} free tip reads left this month</span>
      <button type="button" className="btn-ghost btn-sm" onClick={() => navigate('/pricing')}>Go Pro for unlimited</button>
    </div>
  ) : null;

  if (!st.linked) {
    return (
      <>
        <p className="muted" style={{ marginTop: 0, fontSize: 13, lineHeight: 1.5 }}>
          Forward a tip, or a screenshot of a bet, to the Betbooks bot on Telegram. The bot adds it here as a pending bet, with an Undo button if it read it wrongly.
        </p>
        {url
          ? <a className="btn-primary" href={url} target="_blank" rel="noreferrer" style={{ display: 'inline-block', padding: '11px 18px', borderRadius: 'var(--radius-sm)', fontWeight: 800, textDecoration: 'none' }}>Open Telegram to connect</a>
          : <button type="button" className="btn-primary" disabled>Getting your link…</button>}
        <p className="muted" style={{ fontSize: 12, margin: '10px 0 0' }}>In Telegram, tap Start. This page updates when you’re connected.</p>
        {allowance}
      </>
    );
  }

  return (
    <>
      <div className="row spread" style={{ gap: 10, marginBottom: 10 }}>
        <div>
          <strong>Connected{st.name ? ` as ${st.name}` : ''}</strong>
          <div className="muted" style={{ fontSize: 12.5 }}>Send tips to @{st.bot}</div>
        </div>
        <button type="button" className="btn-ghost btn-sm" onClick={disconnect}>Disconnect</button>
      </div>
      {allowance}
      <p className="muted" style={{ fontSize: 13, lineHeight: 1.5, margin: '0 0 8px' }}>
        In a group chat? Add the bot to the group (if the group allows it) and reply to any tip with <b>/track</b>. The question comes to you privately.
      </p>
      <p className="muted" style={{ fontSize: 13, lineHeight: 1.5, margin: '0 0 14px' }}>
        {st.autoAdd
          ? <>Tips you send are added straight away. Tap <b>Undo</b> on any the bot read wrongly.</>
          : <>Tap <b>Yes</b> to track a tip or <b>No</b> to skip it. Tips you don’t answer within {st.ttlHours} hour{st.ttlHours === 1 ? '' : 's'} are logged as not placed and show up below.</>}
        {' '}If a post has several bets with their own unit sizes, each is added separately and sized in your units.
      </p>

      <Toggle
        label="Add tips automatically"
        description="On: bets go straight in, with an Undo button. Off: the bot asks “Track this bet?” first."
        checked={st.autoAdd}
        onChange={setAuto}
      />
      <Toggle
        label="Settle reminders"
        description="Ask me in Telegram to settle bets I tracked from Telegram once they're still open, with Won, Lost and Void buttons."
        checked={st.reminders}
        onChange={setReminders}
      />

      {(missed.length > 0 || !st.autoAdd) && <div className="set-subhead" style={{ marginTop: 14 }}>Missed tips<span className="muted">Not placed, so they aren’t in your stats</span></div>}
      {missed.length === 0
        ? (st.autoAdd ? null : <p className="muted" style={{ fontSize: 13, margin: '6px 0 0' }}>Nothing missed. Nice work.</p>)
        : (
          <div className="tg-missed">
            {missed.map((m) => (
              <div key={m.id} className="tg-miss-row">
                <div className="tg-miss-main">
                  <strong>{m.selection}</strong>
                  <span className="muted">{[m.sport, m.event].filter(Boolean).join(' · ')}{m.odds > 1 ? `${m.sport || m.event ? ' · ' : ''}@ ${m.odds}` : ''} · {when(m.at)}</span>
                </div>
                <button type="button" className="btn-ghost btn-sm" onClick={() => dismiss(m.id)} aria-label="Dismiss">✕</button>
              </div>
            ))}
          </div>
        )}
    </>
  );
}
