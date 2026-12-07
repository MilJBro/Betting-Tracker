import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Spinner from '../components/Spinner.jsx';

const ago = (ms) => {
  if (!ms) return 'never';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 90) return 'just now';
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 129600) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};
const joined = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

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
                  </div>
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
