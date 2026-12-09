import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Spinner from '../components/Spinner.jsx';
import Icon from '../components/Icon.jsx';

const ago = (ms) => {
  if (!ms) return 'never';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 90) return 'just now';
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 129600) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};
const joined = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const DEFAULT_SUBJECT = 'Are you up to date with your bets?';
const DEFAULT_MESSAGE = `Falling behind on tracking your bets? A minute of catching up puts your profit, ROI and win rate back in one place.

Don't let it slip.

Add Betbooks to your home screen and logging a bet is one tap away.`;

// Owner-only: run realistic sample tips through the real AI reader and see which it got right.
function TipReaderCheck() {
  const [info, setInfo] = useState(null);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { if (open && !info) api.get('/admin/tip-selftest').then(setInfo).catch((e) => setErr(e.message)); }, [open, info]);
  async function run() {
    setBusy(true); setErr(''); setRes(null);
    try { setRes(await api.post('/admin/tip-selftest', { confirm: true }, { timeoutMs: 150000 })); setConfirming(false); }
    catch (e) { setErr(e.message || 'The test couldn’t run'); }
    setBusy(false);
  }
  return (
    <div className="card perf-card" style={{ marginBottom: 14 }}>
      <button type="button" className="perf-card-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="pch-title"><Icon name="send" size={18} /> Check the Telegram tip reader</span>
        <span className="muted" style={{ fontSize: 13 }}>{open ? 'Close' : 'Run a check'}</span>
      </button>
      {open && (
        <div className="email-composer">
          <p className="muted" style={{ fontSize: 13, margin: '0 0 10px', lineHeight: 1.5 }}>
            Runs {info?.cases ?? 'a set of'} realistic sample tips (singles, each-way, accumulators, several bets in one post, results, system bets) through the real AI reader and shows which it got right. It checks selections, odds, unit sizes and bet types.
          </p>
          {err && <div className="error-banner">{err}</div>}
          {info && !info.ai && <div className="error-banner">AI reading isn’t switched on on this server.</div>}
          {!confirming && !busy && <button type="button" className="btn-primary" disabled={!info?.ai} onClick={() => setConfirming(true)}>Run the check</button>}
          {confirming && !busy && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 13 }}>This uses {info?.cases} AI reads and takes about a minute.</span>
              <button type="button" className="btn-primary btn-sm" onClick={run}>Run now</button>
              <button type="button" className="btn-ghost btn-sm" onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          )}
          {busy && <p className="muted" style={{ margin: 0 }}>Reading {info?.cases} sample tips… about a minute.</p>}
          {res && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontWeight: 800, fontSize: 17 }} className={res.failures.length ? 'neg' : 'pos'}>{res.passed} of {res.total} read correctly</div>
              {res.failures.length === 0 && <p className="muted" style={{ margin: '4px 0 0' }}>Every sample came out right.</p>}
              {res.failures.map((f) => (
                <div key={f.name} className="tip-fail">
                  <strong>{f.name}</strong>
                  <div className="muted tf-post">“{f.text}”</div>
                  <ul>{f.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
                  {f.read.length > 0 && <div className="muted" style={{ fontSize: 12 }}>It read: {f.read.join(' | ')}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Owner-only: write one email and send it to everyone who hasn't unsubscribed.
function EmailComposer() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [aud, setAud] = useState(null);
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [confirming, setConfirming] = useState(false);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({ kind: '', text: '' });

  const load = () => api.get('/admin/email/audience').then(setAud).catch((e) => setMsg({ kind: 'err', text: e.message }));
  useEffect(() => { if (open) load(); }, [open]);
  // While a send is running, keep the progress fresh.
  useEffect(() => {
    if (!aud?.job?.running) return undefined;
    const iv = setInterval(load, 1500);
    return () => clearInterval(iv);
  }, [aud?.job?.running]);

  async function test() {
    setBusy('test'); setMsg({ kind: '', text: '' });
    try { const r = await api.post('/admin/email/test', { subject, message }); setMsg({ kind: 'ok', text: `Test sent to ${r.to}. Check your inbox and junk folder.` }); }
    catch (e) { setMsg({ kind: 'err', text: e.message }); }
    finally { setBusy(''); }
  }
  async function send() {
    setBusy('send'); setMsg({ kind: '', text: '' });
    try {
      const r = await api.post('/admin/email/send', { subject, message, confirm: word });
      setConfirming(false); setWord('');
      toast(`Sending to ${r.total} ${r.total === 1 ? 'person' : 'people'}…`, 'success');
      await load();
    } catch (e) { setMsg({ kind: 'err', text: e.message }); }
    finally { setBusy(''); }
  }

  const job = aud?.job;
  return (
    <div className="card perf-card" style={{ marginBottom: 14 }}>
      <button type="button" className="perf-card-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="pch-title"><Icon name="log" size={18} /> Email users</span>
        <span className="muted" style={{ fontSize: 13 }}>{open ? 'Close' : 'Write an email'}</span>
      </button>
      {open && (
        <div className="email-composer">
          {aud && (
            <p className="muted" style={{ fontSize: 13, margin: '0 0 10px' }}>
              Goes to <strong>{aud.recipients}</strong> {aud.recipients === 1 ? 'person' : 'people'}
              {aud.unsubscribed ? ` (${aud.unsubscribed} unsubscribed, left out)` : ''}. Each email has an unsubscribe link.
              {!aud.configured && <span style={{ color: 'var(--loss)' }}> Email isn’t set up on the server.</span>}
            </p>
          )}
          <div className="field">
            <label>Subject</label>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} />
          </div>
          <div className="field">
            <label>Message <span className="muted" style={{ fontWeight: 400 }}>(blank line = new paragraph)</span></label>
            <textarea rows={9} value={message} onChange={(e) => setMessage(e.target.value)} />
          </div>
          {msg.text && <div className={msg.kind === 'err' ? 'error-banner' : 'success-banner'}>{msg.text}</div>}
          {job && (
            <div className="muted" style={{ fontSize: 13, margin: '4px 0 10px' }}>
              {job.running ? `Sending… ${job.sent + job.failed} of ${job.total}` : `Last send finished: ${job.sent} sent, ${job.failed} failed.`}
            </div>
          )}
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn-ghost btn-sm" onClick={test} disabled={!!busy || job?.running}>{busy === 'test' ? 'Sending…' : 'Send me a test'}</button>
            {!confirming ? (
              <button type="button" className="btn-primary btn-sm" onClick={() => { setConfirming(true); setMsg({ kind: '', text: '' }); }} disabled={!!busy || job?.running || !aud?.recipients}>
                Send to {aud?.recipients ?? '…'}
              </button>
            ) : (
              <div className="user-confirm" style={{ flex: '1 1 100%' }}>
                <div style={{ fontSize: 13, lineHeight: 1.45 }}>
                  This emails <strong>{aud?.recipients}</strong> {aud?.recipients === 1 ? 'person' : 'people'} straight away and can’t be undone. Have you sent yourself a test? Type <strong>SEND</strong> to confirm.
                </div>
                <input value={word} onChange={(e) => setWord(e.target.value)} placeholder="SEND" aria-label="Type SEND to confirm" autoComplete="off" autoCapitalize="characters" />
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn-primary btn-sm" onClick={send} disabled={!!busy || word.trim().toUpperCase() !== 'SEND'}>{busy === 'send' ? 'Starting…' : 'Send now'}</button>
                  <button type="button" className="btn-ghost btn-sm" onClick={() => { setConfirming(false); setWord(''); }} disabled={!!busy}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Private owner-only list of every account, with a safe way to delete the ones
// that are really just your own test accounts.
export default function AdminUsers() {
  const { user } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [noBets, setNoBets] = useState(false);
  const [open, setOpen] = useState(null); // id of the row showing its delete confirm
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [rowErr, setRowErr] = useState('');

  useEffect(() => {
    api.get('/admin/users').then((d) => setUsers(d.users)).catch((e) => setErr(e.message || 'Could not load users'));
  }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (users || []).filter((u) =>
      (!needle || u.email.toLowerCase().includes(needle) || u.username.toLowerCase().includes(needle)) &&
      (!noBets || u.bets === 0));
  }, [users, q, noBets]);

  if (user && !user.isAdmin) return <Navigate to="/" replace />;

  async function toggleBlock(u) {
    try {
      const d = await api.post(`/admin/users/${u.id}/community-block`, { blocked: !u.blocked });
      setUsers((list) => list.map((x) => (x.id === u.id ? { ...x, blocked: d.blocked, listed: d.blocked ? false : x.listed } : x)));
      toast(d.blocked ? `Hid ${u.username} from the community` : `${u.username} can use the community again`);
    } catch (e) { toast(e.message || 'Could not update', 'error'); }
  }

  const begin = (id) => { setOpen(id); setTyped(''); setRowErr(''); };
  async function remove(u) {
    setBusy(true); setRowErr('');
    try {
      await api.del(`/admin/users/${u.id}`, { email: typed });
      setUsers((list) => list.filter((x) => x.id !== u.id));
      setOpen(null);
      toast(`Deleted ${u.username}`, 'success');
    } catch (e) {
      setRowErr(e.message || 'Could not delete this account');
    } finally { setBusy(false); }
  }

  return (
    <div className="main">
      <div className="perf-head">
        <h1>Users{users ? ` · ${users.length}` : ''}</h1>
        <Link to="/admin" className="btn-ghost btn-sm">← Insights</Link>
      </div>
      <p className="muted" style={{ fontSize: 13, margin: '-4px 2px 14px' }}>
        Every account on the site. Deleting one is permanent and removes its bets, settings and any subscription.
      </p>

      <EmailComposer />
      <TipReaderCheck />

      {err && <div className="error-banner">{err}</div>}
      {!users && !err && <Spinner />}

      {users && (
        <>
          <div className="user-tools">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" aria-label="Search users" />
            <div className="user-filter">
              <span>No bets only</span>
              <label className="switch">
                <input type="checkbox" checked={noBets} onChange={(e) => setNoBets(e.target.checked)} aria-label="Show only accounts with no bets" />
                <span className="slider" />
              </label>
            </div>
          </div>

          <div className="user-list">
            {shown.map((u) => (
              <div className="user-row" key={u.id}>
                <div className="user-main">
                  <div className="user-name">
                    {u.username}
                    {u.you && <span className="badge won" style={{ textTransform: 'none', marginLeft: 8 }}>You</span>}
                    {!u.you && u.owner && <span className="badge" style={{ textTransform: 'none', marginLeft: 8 }}>Owner</span>}
                  </div>
                  <div className="user-email">{u.email}</div>
                  <div className="user-meta">
                    Joined {joined(u.createdAt)} · {u.bets} bet{u.bets === 1 ? '' : 's'} · {u.paying ? 'Paying (Pro)' : u.plan === 'pro' ? 'Pro' : 'Free'}
                    {u.source ? ` · from ${u.source}` : ''} · last seen {ago(u.lastSeen)}
                    {u.blocked ? ' · hidden from community' : u.listed ? ` · in community (${u.followers} follower${u.followers === 1 ? '' : 's'})` : u.shared ? ' · share page on' : ''}
                  </div>
                  {(u.shared || u.blocked) && !u.owner && (
                    <button type="button" className="btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => toggleBlock(u)}>
                      {u.blocked ? 'Allow in community' : 'Hide from community'}
                    </button>
                  )}
                </div>
                {!u.owner && !u.you && open !== u.id && (
                  <button type="button" className="btn-ghost btn-sm user-del" onClick={() => begin(u.id)}>Delete</button>
                )}
                {open === u.id && (
                  <div className="user-confirm">
                    <div style={{ fontSize: 13, lineHeight: 1.45 }}>
                      This permanently deletes <strong>{u.username}</strong>, {u.bets} bet{u.bets === 1 ? '' : 's'} included.
                      {u.paying && ' Their subscription will be cancelled.'} Type their email to confirm:
                    </div>
                    <input
                      type="email" value={typed} onChange={(e) => setTyped(e.target.value)}
                      placeholder={u.email} aria-label={`Type ${u.email} to confirm`} autoComplete="off" autoCapitalize="off" spellCheck="false"
                    />
                    {rowErr && <div className="error-banner" style={{ margin: 0 }}>{rowErr}</div>}
                    <div className="row" style={{ gap: 8 }}>
                      <button type="button" className="btn-danger btn-sm" disabled={busy || typed.trim().toLowerCase() !== u.email.toLowerCase()} onClick={() => remove(u)}>
                        {busy ? 'Deleting…' : 'Delete forever'}
                      </button>
                      <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => setOpen(null)}>Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
            {shown.length === 0 && <div className="muted" style={{ padding: 14 }}>No accounts match.</div>}
          </div>
        </>
      )}
    </div>
  );
}
