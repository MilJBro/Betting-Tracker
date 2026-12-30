import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Icon from '../components/Icon.jsx';
import Spinner from '../components/Spinner.jsx';

const RANGES = [
  { key: 'today', label: 'Today' },
  { key: 7, label: '7d' },
  { key: 30, label: '30d' },
  { key: 90, label: '90d' },
];

// Friendly labels for the app's routes so the pages list reads plainly.
const PAGE_LABELS = {
  '/': 'Dashboard',
  '/bets': 'My bets',
  '/analytics': 'Analytics',
  '/customise': 'Customise',
  '/pricing': 'Plans / pricing',
  '/account': 'Account',
  '/admin': 'Insights (admin)',
  '/share/:id': 'Shared record',
  '/blog': 'Guides',
  '/blog/:slug': 'Guide article',
  '/reset-password': 'Password reset',
  '/terms': 'Terms',
  '/privacy': 'Privacy',
};
const pageLabel = (p) => PAGE_LABELS[p] || p;

function fmtDuration(sec) {
  if (!sec || sec < 1) return '0s';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}
// 2-letter ISO country code → full name (e.g. "GB" → "United Kingdom").
const REGION_NAMES = (() => {
  try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; }
})();
const countryName = (code) => {
  if (!code) return 'Unknown';
  try { return (REGION_NAMES && REGION_NAMES.of(code)) || code; } catch { return code; }
};
const pctOf = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
// "Today" is measured in YOUR time zone, so tell the server the offset.
const tzQuery = () => `&tz=${new Date().getTimezoneOffset()}`;
const rangeWord = (days) => (days === 'today' ? 'today' : `${days}d`);
const fmtDay = (d) => {
  if (/^\d{2}$/.test(d)) return `${d}:00`; // an hour of today
  const dt = new Date(d + 'T00:00:00');
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

// A tile. With `onOpen` it's a button that opens that metric's deep dive.
function Kpi({ icon, label, value, sub, live, onOpen }) {
  const body = (
    <>
      <span className="k">{live && <span className="live-dot" />}<Icon name={icon} size={13} /> {label}{onOpen && <Icon name="chevron" size={13} className="kpi-go" />}</span>
      <span className="v">{value}</span>
      {sub && <span className="s">{sub}</span>}
    </>
  );
  return onOpen
    ? <button type="button" className="kpi tap" onClick={onOpen}>{body}</button>
    : <div className="kpi">{body}</div>;
}

// The deep-dive sheet: summary figures, a daily chart, then ranked lists. The
// server returns every metric in the same shape (see routes/admin.js DETAILS).
function DetailSheet({ metric, days, onClose }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    setD(null); setErr('');
    api.get(`/admin/detail?metric=${metric}&days=${days}${tzQuery()}`)
      .then((x) => { if (!off) setD(x); })
      .catch((e) => { if (!off) setErr(e.message || 'Could not load this'); });
    return () => { off = true; };
  }, [metric, days]);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const data = d?.series?.data || [];
  return createPortal(
    <div className="modal-overlay" onMouseDown={onClose}>
      <div className="modal detail-sheet" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={d?.title || 'Details'}>
        <div className="row spread" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 20 }}>{d?.title || 'Loading…'}</h2>
          <button type="button" className="btn-ghost btn-sm" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {err && <div className="error-banner">{err}</div>}
        {!d && !err && <Spinner />}
        {d && (
          <>
            <div className="ds-summary">
              {d.summary.map((x) => (
                <div key={x.label}><span className="k">{x.label}</span><span className="v">{x.value}</span></div>
              ))}
            </div>
            {data.length >= 2 && (
              <div className="ds-chart">
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>{d.series.label}</div>
                <ResponsiveContainer width="100%" height={150}>
                  <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="d" tickFormatter={fmtDay} tick={{ fill: 'var(--muted)', fontSize: 10 }} minTickGap={22} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} axisLine={false} tickLine={false} width={34} />
                    <Tooltip
                      cursor={{ fill: 'var(--border)', opacity: 0.4 }}
                      contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text)', fontSize: 12 }}
                      labelFormatter={fmtDay}
                      formatter={(v) => [v + (d.series.unit || ''), d.series.label]}
                    />
                    <Bar dataKey="v" fill="var(--primary)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            {d.lists.map((l) => {
              const nums = l.rows.map((r) => (typeof r.value === 'number' ? r.value : null));
              const max = Math.max(1, ...nums.filter((n) => n != null));
              return (
                <div key={l.title} className="ds-list">
                  <div className="set-subhead" style={{ marginTop: 14 }}>{l.title}</div>
                  {l.rows.length === 0 && <p className="muted" style={{ fontSize: 13, margin: '6px 0' }}>Nothing yet.</p>}
                  {l.rows.map((r, i) => (
                    <div key={i} className="ds-row">
                      <div className="ds-main">
                        <span className="p">{l.page ? pageLabel(r.label) : (/^[A-Z]{2}$/.test(r.label) ? countryName(r.label) : r.label)}</span>
                        {r.sub && <span className="s">{r.sub}</span>}
                      </div>
                      {nums[i] != null && <span className="tp-bar"><i style={{ width: `${Math.max(4, (nums[i] / max) * 100)}%` }} /></span>}
                      <span className="tp-n">{r.value}</span>
                    </div>
                  ))}
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>,
    document.body
  );
}

// The range you last picked (Today, 7d, 30d, 90d) is remembered on this device, so a refresh stays where you were.
const RANGE_KEY = 'bt_insights_range';
function savedRange() {
  try {
    const v = localStorage.getItem(RANGE_KEY);
    const hit = RANGES.find((r) => String(r.key) === v);
    if (hit) return hit.key;
  } catch { /* storage blocked: fall back to 30 days */ }
  return 30;
}

// The sign-up journey for people who first showed up in the chosen range. Each step only counts people who also
// got through the one before it, so the bars always shrink and the drop-offs are real.
const STEP_LABELS = {
  welcome: 'Welcome screen',
  'q-1': 'Question 1 · How do you bet?',
  'q-2': 'Question 2 · What do you bet on?',
  'q-3': 'Question 3 · Bets per week',
  'q-4': 'Question 4 · What you want',
  telegram: 'Telegram question',
  prefs: 'Currency and odds',
  setup: 'Set-up',
  done: 'Finished',
};
const STEP_ORDER = Object.keys(STEP_LABELS);
const PROMPT_LABELS = {
  track: 'Pressed Save on a bet',
  saved: 'Tapped Create account',
  pro: 'Tried to get Pro',
  login: 'Chose Log in',
  generic: 'Other',
};

function FunnelRow({ label, n, base, prev, strong }) {
  const w = base > 0 ? Math.max(n > 0 ? 3 : 0, Math.round((n / base) * 100)) : 0;
  return (
    <div className="fn-row">
      <div className="fn-top">
        <span className={strong ? 'fn-l strong' : 'fn-l'}>{label}</span>
        <span className="fn-n">{n}{prev != null && prev > 0 ? <em> · {pctOf(n, prev)}%</em> : null}</span>
      </div>
      <div className="fn-bar"><i style={{ width: `${w}%` }} /></div>
    </div>
  );
}

function FunnelCard({ f, days }) {
  if (!f) return null;
  const word = rangeWord(days);
  const steps = [
    ['Started (guest or sign-up)', f.started],
    ['Made an account', f.accounts],
    ['Logged their first bet', f.firstBet],
    ['Logged 5 or more bets', f.fiveBets],
  ];
  const byPath = Object.fromEntries((f.steps || []).map((r) => [r.path, r.n]));
  const screens = STEP_ORDER.map((k) => ({ k, n: byPath[`/onboarding/${k}`] || 0 })).filter((r) => r.n > 0);
  const prompts = (f.steps || []).filter((r) => r.path.startsWith('/prompt/')).sort((a, b) => b.n - a.n);
  const top = screens[0]?.n || 0;
  return (
    <div className="card perf-card">
      <div className="perf-card-head static">
        <span className="pch-title"><Icon name="trend" size={18} /> Sign-up funnel · {word}</span>
      </div>
      <p className="muted" style={{ fontSize: 12.5, margin: '0 2px 10px' }}>
        People who first showed up in this period. Each step only counts people who got through the one above.
      </p>
      <div className="fn-lead">
        <span><b>{f.landingVisitors}</b> visited the landing page</span>
        <span className="fn-arrow">→</span>
        <span><b>{f.started}</b> started{f.landingVisitors > 0 ? <em> · {pctOf(f.started, f.landingVisitors)}%</em> : null}</span>
      </div>
      {f.started === 0 ? (
        <p className="muted" style={{ fontSize: 13, margin: '10px 2px 2px' }}>Nobody started in this period yet.</p>
      ) : (
        <>
          {steps.map(([label, n], i) => (
            <FunnelRow key={label} label={label} n={n} base={f.started} prev={i === 0 ? null : steps[i - 1][1]} strong={i === 0} />
          ))}
          <div className="fn-side">
            <div className="tp-row"><span className="p" style={{ maxWidth: '70%' }}>Finished the sign-up questions</span><span className="tp-n" style={{ marginLeft: 'auto' }}>{f.questions} · {pctOf(f.questions, f.started)}%</span></div>
            <div className="tp-row"><span className="p" style={{ maxWidth: '70%' }}>Came back on another day</span><span className="tp-n" style={{ marginLeft: 'auto' }}>{f.cameBackOf > 0 ? `${f.cameBack} of ${f.cameBackOf} · ${pctOf(f.cameBack, f.cameBackOf)}%` : 'too early'}</span></div>
            <div className="tp-row"><span className="p" style={{ maxWidth: '70%' }}>Connected Telegram</span><span className="tp-n" style={{ marginLeft: 'auto' }}>{f.telegram} of {f.accounts}</span></div>
            <div className="tp-row"><span className="p" style={{ maxWidth: '70%' }}>On Pro</span><span className="tp-n" style={{ marginLeft: 'auto' }}>{f.pro} of {f.accounts}</span></div>
          </div>
        </>
      )}

      <div className="fn-h">Where people stop in the sign-up</div>
      {screens.length === 0 ? (
        <p className="muted" style={{ fontSize: 12.5, margin: '2px 2px 0' }}>Nothing recorded yet. Each sign-up screen is counted from now on.</p>
      ) : screens.map((r, i) => (
        <FunnelRow key={r.k} label={STEP_LABELS[r.k]} n={r.n} base={top} prev={i === 0 ? null : screens[i - 1].n} />
      ))}

      {prompts.length > 0 && (
        <>
          <div className="fn-h">"Create an account" prompts shown to guests</div>
          {prompts.map((r) => (
            <div key={r.path} className="tp-row"><span className="p" style={{ maxWidth: '70%' }}>{PROMPT_LABELS[r.path.replace('/prompt/', '')] || r.path.replace('/prompt/', '')}</span><span className="tp-n" style={{ marginLeft: 'auto' }}>{r.n}</span></div>
          ))}
        </>
      )}

      {f.bySource?.length > 0 && (
        <>
          <div className="fn-h">By where they came from</div>
          <div className="fn-tbl">
            <span className="fn-th" /><span className="fn-th">Visits</span><span className="fn-th">Started</span><span className="fn-th">Account</span><span className="fn-th">1st bet</span>
            {f.bySource.map((r) => (
              <Fragment key={r.source}>
                <span className="fn-src">{r.source}</span><span>{r.visitors}</span><span>{r.started}</span><span>{r.accounts}</span><span>{r.firstBet}</span>
              </Fragment>
            ))}
          </div>
        </>
      )}
      <p className="muted" style={{ fontSize: 12, margin: '10px 2px 0' }}>Your own devices are left out. Guests with no bets are cleared after 30 days, so the longer ranges can read a little low on "Started".</p>
    </div>
  );
}

export default function AdminStats() {
  const { user } = useAuth();
  const [days, setDaysState] = useState(savedRange);
  const setDays = (k) => {
    setDaysState(k);
    try { localStorage.setItem(RANGE_KEY, String(k)); } catch { /* ignore */ }
  };
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null); // metric key of the open deep dive
  const daysRef = useRef(days);
  daysRef.current = days;

  const load = useCallback((d) => {
    return api.get('/admin/stats?days=' + d + tzQuery())
      .then((res) => { setData(res); setErr(''); })
      .catch((e) => setErr(e.message || 'Could not load stats'));
  }, []);

  // Initial load + reload on range change.
  useEffect(() => {
    setLoading(true);
    load(days).finally(() => setLoading(false));
  }, [days, load]);

  // Poll every 15s for a live feel (uses the currently-selected range).
  useEffect(() => {
    const iv = setInterval(() => load(daysRef.current), 15000);
    return () => clearInterval(iv);
  }, [load]);

  // Only the owner(s) get here. Non-admins are bounced home.
  if (user && !user.isAdmin) return <Navigate to="/" replace />;

  if (loading && !data) return <div className="main"><Spinner /></div>;

  if (err && !data) {
    return (
      <div className="main">
        <h1>Insights</h1>
        <div className="error-banner">{err}</div>
      </div>
    );
  }

  const d = data || {};
  const series = d.series || [];
  const maxPage = Math.max(1, ...(d.topPages || []).map((p) => p.views));
  const maxCountry = Math.max(1, ...(d.topCountries || []).map((c) => c.visitors));

  return (
    <div className="main">
      <div className="perf-head">
        <h1>Insights</h1>
        <div className="seg-mini">
          {RANGES.map((r) => (
            <button key={r.key} type="button" className={days === r.key ? 'on' : ''} onClick={() => setDays(r.key)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <p className="muted" style={{ fontSize: 13, margin: '-4px 2px 16px' }}>
        Live app usage · updates automatically · tap any tile for the detail · <Link to="/admin/users">Manage users</Link>
      </p>

      {/* Live + today */}
      <div className="kpi-grid">
        <Kpi icon="pulse" label="Online now" value={d.liveNow ?? 0} sub="active in last 3 min" live onOpen={() => setOpen('live')} />
        <Kpi icon="account" label="Visitors today" value={d.today?.visitors ?? 0} onOpen={() => setOpen('visitors')} />
        <Kpi icon="eye" label="Views today" value={d.today?.views ?? 0} onOpen={() => setOpen('views')} />
        <Kpi icon="trend" label="Signups today" value={d.today?.signups ?? 0} onOpen={() => setOpen('signups')} />
      </div>

      {/* Range figures */}
      <div className="kpi-grid">
        <Kpi icon="account" label={`Visitors · ${rangeWord(days)}`} value={d.range?.visitors ?? 0} sub={`${d.range?.signups ?? 0} new signups`} onOpen={() => setOpen('visitors')} />
        <Kpi icon="eye" label={`Page views · ${rangeWord(days)}`} value={d.range?.views ?? 0} onOpen={() => setOpen('views')} />
        <Kpi icon="clock" label="Avg. time on app" value={fmtDuration(d.range?.avgSessionSec)} sub="per visit" onOpen={() => setOpen('session')} />
        <Kpi icon="coins" label="Total users" value={d.totals?.users ?? 0} sub={`${d.totals?.pro ?? 0} on Pro`} onOpen={() => setOpen('signups')} />
      </div>

      {/* "Get started" (guest) funnel: how many tried the app, and how many of those then made an account */}
      <div className="kpi-grid">
        <Kpi icon="users" label={`Got started · ${rangeWord(days)}`} value={d.range?.guestsStarted ?? 0} sub="tried the app as a guest" />
        <Kpi icon="check" label={`Then made an account · ${rangeWord(days)}`} value={d.range?.guestsJoined ?? 0}
          sub={d.range?.guestsStarted ? `${Math.round(((d.range.guestsJoined || 0) / d.range.guestsStarted) * 100)}% of guests` : 'none yet'} />
      </div>

      {/* Where they came from */}
      {(() => {
        const list = d.sources || [];
        const x = list.find((r) => r.source === 'X / Twitter') || { visitors: 0, signups: 0 };
        const other = list.filter((r) => r.source !== 'X / Twitter' && r.source !== 'Direct / unknown');
        const otherVisitors = other.reduce((n, r) => n + r.visitors, 0);
        const direct = list.find((r) => r.source === 'Direct / unknown') || { visitors: 0 };
        return (
          <div className="kpi-grid">
            <Kpi icon="globe" label={`From X / Twitter · ${rangeWord(days)}`} value={x.visitors} sub={`${x.signups} signup${x.signups === 1 ? '' : 's'}`} onOpen={() => setOpen('sources')} />
            <Kpi icon="globe" label={`Other sites · ${rangeWord(days)}`} value={otherVisitors} sub={`${direct.visitors} direct or unknown`} onOpen={() => setOpen('sources')} />
          </div>
        );
      })()}

      {/* Who's using it, and are they sticking? */}
      <div className="kpi-grid">
        <Kpi icon="account" label="Active today" value={d.engagement?.dau ?? 0} sub="signed-in users" onOpen={() => setOpen('active')} />
        <Kpi icon="account" label="Active · 7 days" value={d.engagement?.wau ?? 0} sub={`${d.engagement?.mau ?? 0} in 30 days`} onOpen={() => setOpen('active')} />
        <Kpi icon="trend" label="Came back" value={`${d.engagement?.retention7 ?? 0}%`} sub={`of ${d.engagement?.retentionBase ?? 0} signed up 7+ days ago, active this week`} onOpen={() => setOpen('retention')} />
        <Kpi icon="coins" label="Pro conversion" value={`${pctOf(d.totals?.pro, d.totals?.users)}%`} sub={`${d.totals?.pro ?? 0} of ${d.totals?.users ?? 0} users`} onOpen={() => setOpen('pro')} />
      </div>
      <div className="kpi-grid">
        <Kpi icon="bets" label="Bets logged today" value={d.engagement?.betsToday ?? 0} sub={days === 'today' ? undefined : `${d.engagement?.betsRange ?? 0} in ${days}d`} onOpen={() => setOpen('bets')} />
        <Kpi icon="bets" label="Bets logged · all time" value={d.engagement?.betsTotal ?? 0} onOpen={() => setOpen('bets')} />
        <Kpi icon="eye" label="AI scans this month" value={d.engagement?.scansThisMonth ?? 0} onOpen={() => setOpen('scans')} />
        <Kpi icon="globe" label="Public records shared" value={d.engagement?.shares ?? 0} onOpen={() => setOpen('shares')} />
      </div>

      {/* AI reads: every paid call to the AI (scans, Telegram tips, owner checks). The balance itself is in the Anthropic Console. */}
      {d.aiReads && (() => {
        const a = d.aiReads;
        const src = [['scan', 'Scan a bet'], ['telegram', 'Telegram tips'], ['selftest', 'Tip reader checks']];
        const tok = (n) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n));
        return (
          <>
            <div className="kpi-grid">
              <Kpi icon="camera" label="AI reads today" value={a.today} />
              <Kpi icon="camera" label="AI reads this month" value={a.month} sub={`${a.lastMonth} last month`} />
            </div>
            <div className="card perf-card">
              <div className="perf-card-head static">
                <span className="pch-title"><Icon name="camera" size={18} /> AI reads · last 30 days</span>
              </div>
              <ResponsiveContainer width="100%" height={120}>
                <BarChart data={a.daily} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <XAxis dataKey="d" tickFormatter={fmtDay} tick={{ fill: 'var(--muted)', fontSize: 10 }} minTickGap={28} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} axisLine={false} tickLine={false} width={34} />
                  <Tooltip cursor={{ fill: 'var(--border)', opacity: 0.4 }} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text)', fontSize: 12 }} labelFormatter={fmtDay} formatter={(v) => [v, 'AI reads']} />
                  <Bar dataKey="v" fill="var(--primary)" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
              <div className="muted" style={{ fontSize: 12, fontWeight: 700, margin: '10px 2px 2px' }}>This month</div>
              {src.map(([k, label]) => (
                <div key={k} className="tp-row"><span className="p">{label}</span><span className="tp-n" style={{ marginLeft: 'auto' }}>{a.bySource?.[k] ?? 0}</span></div>
              ))}
              <div className="tp-row"><span className="p">Tokens used</span><span className="tp-n" style={{ marginLeft: 'auto' }}>{tok(a.tokensIn)} in · {tok(a.tokensOut)} out</span></div>
              <p className="muted" style={{ fontSize: 12, margin: '8px 2px 0' }}>Each read is one paid AI call. A Telegram album counts one per picture. For the balance and cost, open the Anthropic Console → Billing.</p>
            </div>
          </>
        );
      })()}

      <FunnelCard f={d.funnel} days={days} />

      {/* Trend chart */}
      <div className="card perf-card">
        <div className="perf-card-head static">
          <span className="pch-title"><Icon name="analytics" size={18} /> Visitors &amp; views</span>
        </div>
        {series.length >= 2 ? (
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={series} margin={{ top: 8, right: 6, bottom: 0, left: -14 }}>
              <defs>
                <linearGradient id="visFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="viewFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#64748b" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="#64748b" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="d" tickFormatter={fmtDay} tick={{ fill: 'var(--muted)', fontSize: 11 }} minTickGap={24} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} width={34} />
              <Tooltip
                contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text)', fontSize: 12 }}
                labelFormatter={fmtDay}
                formatter={(v, name) => [v, name === 'views' ? 'Views' : 'Visitors']}
              />
              <Area type="monotone" dataKey="views" stroke="#94a3b8" strokeWidth={1.6} fill="url(#viewFill)" />
              <Area type="monotone" dataKey="visitors" stroke="var(--primary)" strokeWidth={2.4} fill="url(#visFill)" />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <p className="muted" style={{ fontSize: 13, padding: '8px 2px' }}>
            Not enough data yet — visitor trends appear here as the app is used.
          </p>
        )}
      </div>

      {/* Live now — what people are viewing */}
      {(d.livePages?.length > 0) && (
        <div className="card perf-card">
          <div className="perf-card-head static">
            <span className="pch-title"><span className="live-dot" /> On the app right now</span>
          </div>
          {d.livePages.map((p) => (
            <div key={p.path} className="tp-row">
              <span className="p">{pageLabel(p.path)}</span>
              <span className="tp-n">{p.n} {p.n === 1 ? 'person' : 'people'}</span>
            </div>
          ))}
        </div>
      )}

      {/* Most visited pages */}
      <div className="card perf-card">
        <div className="perf-card-head static">
          <span className="pch-title"><Icon name="bets" size={18} /> Most visited pages</span>
        </div>
        {(d.topPages?.length > 0) ? d.topPages.map((p) => (
          <div key={p.path} className="tp-row">
            <span className="p" title={p.path}>{pageLabel(p.path)}</span>
            <span className="tp-bar"><i style={{ width: `${Math.max(4, (p.views / maxPage) * 100)}%` }} /></span>
            <span className="tp-n">{p.views}</span>
          </div>
        )) : (
          <p className="muted" style={{ fontSize: 13, padding: '8px 2px' }}>No page views recorded yet.</p>
        )}
      </div>

      {/* Where visitors are from */}
      <div className="card perf-card">
        <div className="perf-card-head static">
          <span className="pch-title"><Icon name="globe" size={18} /> Top countries</span>
        </div>
        {(d.topCountries?.length > 0) ? d.topCountries.map((c) => (
          <div key={c.country} className="tp-row">
            <span className="p">{countryName(c.country)}</span>
            <span className="tp-bar"><i style={{ width: `${Math.max(4, (c.visitors / maxCountry) * 100)}%` }} /></span>
            <span className="tp-n">{c.visitors}</span>
          </div>
        )) : (
          <p className="muted" style={{ fontSize: 13, padding: '8px 2px' }}>No country data yet.</p>
        )}
      </div>

      {open && <DetailSheet metric={open} days={days} onClose={() => setOpen(null)} />}

      <p className="muted" style={{ fontSize: 12, textAlign: 'center', margin: '4px 0 8px' }}>
        Private to you · first-party analytics · no third parties
      </p>
    </div>
  );
}
