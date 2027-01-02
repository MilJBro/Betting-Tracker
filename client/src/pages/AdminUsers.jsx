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

// Owner-only: run sample tips through the real AI reader and see which it got right. Either the fixed
// standard set, or samples built to order: a category (horse racing, football...), how many, and which
// kinds of bet (singles, accumulators, bet builders...).
function TipReaderCheck() {
  const [info, setInfo] = useState(null);
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('standard');
  const [count, setCount] = useState(20);
  const [picked, setPicked] = useState({}); // category -> { typeKey: bool }, all on until switched off
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [err, setErr] = useState('');
  const [reuseSeed, setReuseSeed] = useState(null);
  useEffect(() => { if (open && !info) api.get('/admin/tip-selftest').then(setInfo).catch((e) => setErr(e.message)); }, [open, info]);

  const cat = info?.categories?.find((c) => c.key === category);
  const fixed = !cat || cat.fixed;
  const typeOn = (k) => picked[category]?.[k] !== false;
  const chosen = fixed ? [] : cat.types.filter((t) => typeOn(t.key)).map((t) => t.key);
  const n = fixed ? info?.cases : Math.max(1, Math.min(info?.max || 40, Math.round(Number(count) || 1)));
  const flip = (k) => setPicked((p) => ({ ...p, [category]: { ...(p[category] || {}), [k]: !typeOn(k) } }));

  async function run(seed) {
    setBusy(true); setErr(''); setRes(null); setShowAll(false);
    try {
      const body = fixed ? { confirm: true } : { confirm: true, category, count: n, types: chosen, ...(seed ? { seed } : {}) };
      setRes(await api.post('/admin/tip-selftest', body, { timeoutMs: 240000 }));
      setConfirming(false);
    } catch (e) { setErr(e.message || 'The test couldn’t run'); }
    setBusy(false);
  }
  const canRun = info?.ai && (fixed || chosen.length > 0);

  return (
    <div className="set-item">
      <button type="button" className="set-line" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Icon name="send" size={18} />
        <span className="set-line-txt"><strong>Check the Telegram tip reader</strong><span className="muted">Runs sample tips through the real AI</span></span>
        <Icon name="chevron" size={16} className={open ? 'in-go open' : 'in-go down'} />
      </button>
      {open && (
        <div className="email-composer">
          <p className="muted" style={{ fontSize: 13, margin: '0 0 10px', lineHeight: 1.5 }}>
            Runs sample tips through the real AI reader and shows which it got right: selections, odds, unit sizes, each-way and bet types. Pick the standard set, or build your own mix.
          </p>
          {err && <div className="error-banner">{err}</div>}
          {info && !info.ai && <div className="error-banner">AI reading isn’t switched on on this server.</div>}

          {info && (
            <div className="tc-opts">
              <label className="tc-row">
                <span>What to test</span>
                <select value={category} onChange={(e) => { setCategory(e.target.value); setConfirming(false); }} disabled={busy}>
                  {info.categories.map((c) => <option key={c.key} value={c.key}>{c.label}{c.fixed ? ` (${info.cases} samples)` : ''}</option>)}
                </select>
              </label>
              {!fixed && (
                <>
                  <label className="tc-row">
                    <span>How many tips</span>
                    <input type="number" min="1" max={info.max} value={count} onChange={(e) => { setCount(e.target.value); setConfirming(false); }} disabled={busy} />
                  </label>
                  <div className="tc-row tc-types">
                    <span>Kinds of bet</span>
                    <div>
                      {cat.types.map((t) => (
                        <button key={t.key} type="button" className={'tc-chip' + (typeOn(t.key) ? ' on' : '')} aria-pressed={typeOn(t.key)} disabled={busy}
                          onClick={() => { flip(t.key); setConfirming(false); }}>
                          {typeOn(t.key) ? '✓ ' : ''}{t.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="muted" style={{ fontSize: 12, margin: '2px 0 0' }}>Each tip is laid out differently (prices as fractions, decimals or American, units written several ways, EW in different places). Up to {info.max} at a time.</p>
                </>
              )}
            </div>
          )}

          {!confirming && !busy && <button type="button" className="btn-primary" style={{ marginTop: 10 }} disabled={!canRun} onClick={() => setConfirming(true)}>Run the check</button>}
          {confirming && !busy && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
              <span style={{ fontSize: 13 }}>This uses {n} AI reads and takes about {Math.max(1, Math.round(n / 20))} minute{n > 30 ? 's' : ''}.</span>
              <button type="button" className="btn-primary btn-sm" onClick={() => run(reuseSeed)}>Run now</button>
              <button type="button" className="btn-ghost btn-sm" onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          )}
          {busy && <p className="muted" style={{ margin: '10px 0 0' }}>Reading {n} sample tips… this can take a minute or two.</p>}

          {res && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontWeight: 600, fontSize: 17 }} className={res.failures.length ? 'neg' : 'pos'}>{res.passed} of {res.total} read correctly</div>
              {res.seed && (
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  Sample set #{res.seed}. <button type="button" className="link-btn" onClick={() => { setReuseSeed(res.seed); setConfirming(true); }}>Run these same samples again</button>
                </div>
              )}
              {res.failures.length === 0 && <p className="muted" style={{ margin: '4px 0 0' }}>Every sample came out right.</p>}
              {res.failures.map((f) => (
                <div key={f.name} className="tip-fail">
                  <strong>{f.name}</strong>
                  <div className="muted tf-post">“{f.text}”</div>
                  <ul>{f.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
                  {f.read.length > 0 && <div className="muted" style={{ fontSize: 12 }}>It read: {f.read.join(' | ')}</div>}
                </div>
              ))}
              {res.results && res.results.length > res.failures.length && (
                <>
                  <button type="button" className="link-btn" style={{ marginTop: 10 }} onClick={() => setShowAll((v) => !v)}>{showAll ? 'Hide the ones it got right' : `Show all ${res.total} samples`}</button>
                  {showAll && res.results.filter((x) => !x.problems.length).map((x) => (
                    <div key={x.name} className="tip-ok">
                      <strong>✓ {x.name}</strong>
                      <div className="muted tf-post">“{x.text}”</div>
                      {x.read.length > 0 && <div className="muted" style={{ fontSize: 12 }}>Read: {x.read.join(' | ')}</div>}
                    </div>
                  ))}
                </>
              )}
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
    <div className="set-item">
      <button type="button" className="set-line" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Icon name="log" size={18} />
        <span className="set-line-txt"><strong>Email users</strong><span className="muted">One email to everyone who hasn’t unsubscribed</span></span>
        <Icon name="chevron" size={16} className={open ? 'in-go open' : 'in-go down'} />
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
  const [show, setShow] = useState('all'); // all | none (no bets) | pro
  const [open, setOpen] = useState(null); // id of the account whose details are open
  const [asking, setAsking] = useState(false); // ...and whether it's showing the delete confirm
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
      (show === 'all' || (show === 'none' ? u.bets === 0 : u.plan === 'pro' || u.paying)));
  }, [users, q, show]);

  if (user && !user.isAdmin) return <Navigate to="/" replace />;

  async function toggleBlock(u) {
    try {
      const d = await api.post(`/admin/users/${u.id}/community-block`, { blocked: !u.blocked });
      setUsers((list) => list.map((x) => (x.id === u.id ? { ...x, blocked: d.blocked, listed: d.blocked ? false : x.listed } : x)));
      toast(d.blocked ? `Hid ${u.username} from the community` : `${u.username} can use the community again`);
    } catch (e) { toast(e.message || 'Could not update', 'error'); }
  }

  const view = (id) => { setOpen((o) => (o === id ? null : id)); setAsking(false); setTyped(''); setRowErr(''); };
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

  const count = (fn) => (users || []).filter(fn).length;
  const TABS = [
    ['all', 'All', (users || []).length],
    ['none', 'No bets', count((u) => u.bets === 0)],
    ['pro', 'Pro', count((u) => u.plan === 'pro' || u.paying)],
  ];

  return (
    <div className="main own">
      <div className="page-head">
        <h1>Users</h1>
        <Link to="/admin" className="in-link">Back to Insights</Link>
      </div>

      <div className="card us-tools">
        <EmailComposer />
        <TipReaderCheck />
      </div>

      {err && <div className="error-banner">{err}</div>}
      {!users && !err && <Spinner />}

      {users && (
        <>
          <div className="lg-tabs" role="group" aria-label="Show">
            {TABS.map(([k, label, n]) => (
              <button key={k} type="button" className={show === k ? 'on' : ''} aria-pressed={show === k} onClick={() => setShow(k)}>{label} <span>{n}</span></button>
            ))}
          </div>
          <input type="search" className="us-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" aria-label="Search users" />

          <div className="card us-list">
            {shown.map((u) => (
              <div className="us-item" key={u.id}>
                <button type="button" className="us-row" aria-expanded={open === u.id} onClick={() => view(u.id)}>
                  <span className="in-l">
                    <b>{u.username}{u.you ? <i>You</i> : u.owner ? <i>Owner</i> : null}</b>
                    <span className="muted">{u.email}</span>
                  </span>
                  <span className="us-side">
                    <b>{u.bets} bet{u.bets === 1 ? '' : 's'}</b>
                    <span className="muted">{u.plan === 'pro' || u.paying ? 'Pro' : 'Free'}, {ago(u.lastSeen)}</span>
                  </span>
                </button>
                {open === u.id && (
                  <div className="us-more">
                    <dl className="pf-list">
                      <div><dt>Joined</dt><dd>{joined(u.createdAt)}</dd></div>
                      <div><dt>Plan</dt><dd>{u.paying ? 'Pro, paying' : u.plan === 'pro' ? 'Pro' : 'Free'}</dd></div>
                      <div><dt>Came from</dt><dd>{u.source || 'Unknown'}</dd></div>
                      <div><dt>Last seen</dt><dd>{ago(u.lastSeen)}</dd></div>
                      <div><dt>Share page</dt><dd>{u.blocked ? 'Hidden from community' : u.listed ? `In community, ${u.followers} follower${u.followers === 1 ? '' : 's'}` : u.shared ? 'On' : 'Off'}</dd></div>
                    </dl>
                    {!asking && (
                      <div className="us-acts">
                        {(u.shared || u.blocked) && !u.owner && (
                          <button type="button" className="btn-ghost" onClick={() => toggleBlock(u)}>{u.blocked ? 'Allow in community' : 'Hide from community'}</button>
                        )}
                        {!u.owner && !u.you && <button type="button" className="btn-ghost neg" onClick={() => setAsking(true)}>Delete account</button>}
                      </div>
                    )}
                    {asking && (
                      <div className="user-confirm">
                        <div>
                          This permanently deletes <strong>{u.username}</strong> with their settings and {u.bets} bet{u.bets === 1 ? '' : 's'}.
                          {u.paying && ' Their subscription will be cancelled.'} Type their email to confirm.
                        </div>
                        <input
                          type="email" value={typed} onChange={(e) => setTyped(e.target.value)}
                          placeholder={u.email} aria-label={`Type ${u.email} to confirm`} autoComplete="off" autoCapitalize="off" spellCheck="false"
                        />
                        {rowErr && <div className="error-banner" style={{ margin: 0 }}>{rowErr}</div>}
                        <div className="us-acts">
                          <button type="button" className="btn-danger" disabled={busy || typed.trim().toLowerCase() !== u.email.toLowerCase()} onClick={() => remove(u)}>
                            {busy ? 'Deleting…' : 'Delete forever'}
                          </button>
                          <button type="button" className="btn-ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            {shown.length === 0 && <p className="muted us-none">No accounts match</p>}
          </div>
        </>
      )}
    </div>
  );
}
