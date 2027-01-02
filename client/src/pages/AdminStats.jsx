import { useCallback, useEffect, useRef, useState } from 'react';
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
  { key: 7, label: '7 days' },
  { key: 30, label: '30 days' },
  { key: 90, label: '90 days' },
];

// Friendly labels for the app's routes so the pages list reads plainly.
const PAGE_LABELS = {
  '/': 'Dashboard',
  '/bets': 'My bets',
  '/analytics': 'Analytics',
  '/customise': 'Customise',
  '/pricing': 'Plans / pricing',
  '/account': 'Account',
  '/admin': 'Insights',
  '/admin/users': 'Users',
  '/offers': 'Offers',
  '/calculators': 'Calculators',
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
const rangeWord = (days) => (days === 'today' ? 'today' : `last ${days} days`);
const fmtDay = (d) => {
  if (/^\d{2}$/.test(d)) return `${d}:00`; // an hour of today
  const dt = new Date(d + 'T00:00:00');
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

// A line in a card: what it is, a note under it, and the figure on the right. With `onOpen` it opens the detail.
function Line({ label, sub, value, bar, onOpen, title }) {
  const body = (
    <>
      <span className="in-l"><b title={title}>{label}</b>{sub && <span className="muted">{sub}</span>}</span>
      {bar != null && <span className="in-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, bar)}%` }} /></span>}
      <span className="in-v">{value}</span>
      {onOpen && <Icon name="chevron" size={14} className="in-go" />}
    </>
  );
  return onOpen
    ? <button type="button" className="in-line" onClick={onOpen}>{body}</button>
    : <div className="in-line">{body}</div>;
}

// A headline figure in the strip at the top of a card.
function Fig({ label, value, live, onOpen }) {
  return (
    <button type="button" className="in-fig" onClick={onOpen}>
      <span>{live && <i className={value > 0 ? 'in-dot on' : 'in-dot'} />}{label}</span>
      <b>{value}</b>
    </button>
  );
}

const TIP = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text)', fontSize: 12 };
const TICK = { fill: 'var(--muted)', fontSize: 11 };

// Simple bars, one per day (or hour).
function DayBars({ data, label, unit = '', height = 150 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -14 }}>
        <CartesianGrid stroke="var(--border)" strokeOpacity={0.55} vertical={false} />
        <XAxis dataKey="d" tickFormatter={fmtDay} tick={TICK} minTickGap={24} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={TICK} axisLine={false} tickLine={false} width={40} />
        <Tooltip cursor={{ fill: 'var(--border)', opacity: 0.4 }} contentStyle={TIP} labelFormatter={fmtDay} formatter={(v) => [v + unit, label]} />
        <Bar dataKey="v" fill="var(--primary)" radius={[2, 2, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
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
        <div className="in-sheethead">
          <h2>{d?.title || 'Loading…'}</h2>
          <button type="button" className="in-x" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {err && <div className="error-banner">{err}</div>}
        {!d && !err && <Spinner />}
        {d && (
          <>
            <div className="in-sum">
              {d.summary.map((x) => <div key={x.label}><span>{x.label}</span><b>{x.value}</b></div>)}
            </div>
            {data.length >= 2 && (
              <div className="in-sec">
                <h3>{d.series.label}</h3>
                <DayBars data={data} label={d.series.label} unit={d.series.unit || ''} />
              </div>
            )}
            {d.lists.map((l) => {
              const nums = l.rows.map((r) => (typeof r.value === 'number' ? r.value : null));
              const max = Math.max(1, ...nums.filter((n) => n != null));
              return (
                <div key={l.title} className="in-sec">
                  <h3>{l.title}</h3>
                  {l.rows.length === 0 && <p className="muted in-note">Nothing yet</p>}
                  {l.rows.map((r, i) => (
                    <Line key={i} sub={r.sub} value={r.value} bar={nums[i] != null ? (nums[i] / max) * 100 : null}
                      label={l.page ? pageLabel(r.label) : (/^[A-Z]{2}$/.test(r.label) ? countryName(r.label) : r.label)} />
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

// One step: the bar is its share of everyone who started, the percentage is how many got here from the step above.
function FunnelRow({ label, n, base, prev }) {
  const w = base > 0 ? Math.max(n > 0 ? 2 : 0, Math.round((n / base) * 100)) : 0;
  return (
    <div className="fn-row">
      <div className="fn-top"><span>{label}</span><span>{prev > 0 ? <em>{pctOf(n, prev)}%</em> : null}<b>{n}</b></span></div>
      <div className="fn-bar"><i style={{ width: `${w}%` }} /></div>
    </div>
  );
}

function FunnelCard({ f, range, days }) {
  if (!f) return null;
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
  const guests = range?.guestsStarted || 0;
  const joined = range?.guestsJoined || 0;
  return (
    <section className="card pf-card">
      <h2>From visitor to regular</h2>
      <p className="muted in-note">
        People who first showed up {days === 'today' ? 'today' : `in the last ${days} days`}. Each step only counts people who got through the one above.
      </p>
      <p className="fn-lead">
        <b>{f.landingVisitors}</b> visited the landing page, <b>{f.started}</b> started{f.landingVisitors > 0 ? ` (${pctOf(f.started, f.landingVisitors)}%)` : ''}
      </p>
      <div className="in-two">
        <div>
          {f.started === 0
            ? <p className="muted in-note">Nobody started in this period yet</p>
            : steps.map(([label, n], i) => <FunnelRow key={label} label={label} n={n} base={f.started} prev={i === 0 ? null : steps[i - 1][1]} />)}
        </div>
        <div className="in-lines">
          <Line label="Tried it as a guest" value={guests} />
          <Line label="Guests who made an account" value={guests ? `${joined} (${pctOf(joined, guests)}%)` : 'None yet'} />
          {f.started > 0 && (
            <>
              <Line label="Finished the sign-up questions" value={`${f.questions} (${pctOf(f.questions, f.started)}%)`} />
              <Line label="Came back on another day" value={f.cameBackOf > 0 ? `${f.cameBack} of ${f.cameBackOf} (${pctOf(f.cameBack, f.cameBackOf)}%)` : 'Too early'} />
              <Line label="Connected Telegram" value={`${f.telegram} of ${f.accounts}`} />
              <Line label="On Pro" value={`${f.pro} of ${f.accounts}`} />
            </>
          )}
        </div>
      </div>

      <div className="in-two">
        <div className="in-sec">
          <h3>Where people stop in the sign-up</h3>
          {screens.length === 0
            ? <p className="muted in-note">Nothing recorded in this period</p>
            : screens.map((r, i) => <FunnelRow key={r.k} label={STEP_LABELS[r.k]} n={r.n} base={top} prev={i === 0 ? null : screens[i - 1].n} />)}
        </div>
        <div>
          {f.bySource?.length > 0 && (
            <div className="in-sec">
              <h3>By where they came from</h3>
              <table className="in-tbl">
                <thead><tr><th><span className="sr-only">Source</span></th><th>Visits</th><th>Started</th><th>Account</th><th>1st bet</th></tr></thead>
                <tbody>
                  {f.bySource.map((r) => (
                    <tr key={r.source}><td>{r.source}</td><td>{r.visitors}</td><td>{r.started}</td><td>{r.accounts}</td><td>{r.firstBet}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {prompts.length > 0 && (
            <div className="in-sec">
              <h3>What made guests see “Create an account”</h3>
              {prompts.map((r) => { const k = r.path.replace('/prompt/', ''); return <Line key={r.path} label={PROMPT_LABELS[k] || k} value={r.n} />; })}
            </div>
          )}
        </div>
      </div>
      <p className="muted in-foot">Your own devices are left out. Guests with no bets are cleared after 30 days, so longer ranges can read a little low on “Started”.</p>
    </section>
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
      <div className="main own">
        <div className="page-head"><h1>Insights</h1></div>
        <div className="error-banner">{err}</div>
      </div>
    );
  }

  const d = data || {};
  const series = d.series || [];
  const e = d.engagement || {};
  const users = d.totals?.users ?? 0;
  const pro = d.totals?.pro ?? 0;
  const sources = d.sources || [];
  const ai = d.aiReads;
  const max = (list, k) => Math.max(1, ...(list || []).map((x) => x[k]));
  const maxPage = max(d.topPages, 'views');
  const maxCountry = max(d.topCountries, 'visitors');
  const maxSource = max(sources, 'visitors');
  const tok = (n) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n));

  return (
    <div className="main own">
      <div className="page-head">
        <h1>Insights</h1>
        <Link to="/admin/users" className="in-link">Manage users</Link>
      </div>

      {/* Right now and today, whatever range is picked below */}
      <section className="card in-figs">
        <Fig label="Online now" value={d.liveNow ?? 0} live onOpen={() => setOpen('live')} />
        <Fig label="Visitors today" value={d.today?.visitors ?? 0} onOpen={() => setOpen('visitors')} />
        <Fig label="Views today" value={d.today?.views ?? 0} onOpen={() => setOpen('views')} />
        <Fig label="Sign-ups today" value={d.today?.signups ?? 0} onOpen={() => setOpen('signups')} />
      </section>

      <div className="lg-tabs" role="group" aria-label="Period">
        {RANGES.map((r) => (
          <button key={r.key} type="button" className={days === r.key ? 'on' : ''} aria-pressed={days === r.key} onClick={() => setDays(r.key)}>{r.label}</button>
        ))}
      </div>

      <section className="card pf-hero">
        <button type="button" className="pf-net in-plain" onClick={() => setOpen('visitors')}>
          <span>Visitors, {rangeWord(days)}</span><b>{d.range?.visitors ?? 0}</b>
        </button>
        <div className="pf-stats">
          <button type="button" className="in-plain" onClick={() => setOpen('views')}><span>Page views</span><b>{d.range?.views ?? 0}</b></button>
          <button type="button" className="in-plain" onClick={() => setOpen('signups')}><span>Sign-ups</span><b>{d.range?.signups ?? 0}</b></button>
          <button type="button" className="in-plain" onClick={() => setOpen('session')}><span>Time per visit</span><b>{fmtDuration(d.range?.avgSessionSec)}</b></button>
        </div>
        {series.length >= 2 ? (
          <div className="in-chart">
            <div className="in-key"><span><i />Visitors</span><span><i className="v" />Page views</span></div>
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={series} margin={{ top: 8, right: 4, bottom: 0, left: -12 }}>
                <CartesianGrid stroke="var(--border)" strokeOpacity={0.55} vertical={false} />
                <XAxis dataKey="d" tickFormatter={fmtDay} tick={TICK} minTickGap={32} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={TICK} axisLine={false} tickLine={false} width={46} />
                <Tooltip contentStyle={TIP} labelFormatter={fmtDay} formatter={(v, name) => [v, name === 'views' ? 'Page views' : 'Visitors']} />
                <Area type="monotone" dataKey="views" stroke="var(--muted)" strokeWidth={1.5} fill="none" />
                <Area type="monotone" dataKey="visitors" stroke="var(--primary)" strokeWidth={2.25} fill="var(--primary)" fillOpacity={0.14} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="muted in-note">The chart appears once there are two or more days to compare</p>}
      </section>

      <FunnelCard f={d.funnel} range={d.range} days={days} />

      <div className="in-cols">
        <section className="card pf-card">
          <h2>People</h2>
          <Line label="Accounts" value={users} onOpen={() => setOpen('signups')} />
          <Line label="On Pro" sub={`${pctOf(pro, users)}% of accounts`} value={pro} onOpen={() => setOpen('pro')} />
          <Line label="Active today" value={e.dau ?? 0} onOpen={() => setOpen('active')} />
          <Line label="Active in the last 7 days" sub={`${e.mau ?? 0} in the last 30`} value={e.wau ?? 0} onOpen={() => setOpen('active')} />
          <Line label="Still using it" sub={`Of ${e.retentionBase ?? 0} who joined over a week ago, active this week`} value={`${e.retention7 ?? 0}%`} onOpen={() => setOpen('retention')} />
        </section>

        <section className="card pf-card">
          <h2>What they do</h2>
          <Line label="Bets logged today" value={e.betsToday ?? 0} onOpen={() => setOpen('bets')} />
          {days !== 'today' && <Line label={`Bets logged, ${rangeWord(days)}`} value={e.betsRange ?? 0} onOpen={() => setOpen('bets')} />}
          <Line label="Bets logged, all time" value={e.betsTotal ?? 0} onOpen={() => setOpen('bets')} />
          <Line label="Slips scanned this month" value={e.scansThisMonth ?? 0} onOpen={() => setOpen('scans')} />
          <Line label="Records shared publicly" value={e.shares ?? 0} onOpen={() => setOpen('shares')} />
        </section>

        <section className="card pf-card">
          <h2>Where visitors come from</h2>
          {sources.length > 0 ? sources.slice(0, 6).map((s) => (
            <Line key={s.source} label={s.source} sub={`${s.signups} sign-up${s.signups === 1 ? '' : 's'}`} value={s.visitors} bar={(s.visitors / maxSource) * 100} />
          )) : <p className="muted in-note">No visits in this period</p>}
          {sources.length > 0 && <button type="button" className="in-more" onClick={() => setOpen('sources')}>See every source</button>}
        </section>

        <section className="card pf-card">
          <h2>Countries</h2>
          {d.topCountries?.length > 0 ? d.topCountries.map((c) => (
            <Line key={c.country} label={countryName(c.country)} value={c.visitors} bar={(c.visitors / maxCountry) * 100} />
          )) : <p className="muted in-note">No country data yet</p>}
        </section>

        <section className="card pf-card">
          <h2>Most visited pages</h2>
          {d.topPages?.length > 0 ? d.topPages.map((p) => (
            <Line key={p.path} label={pageLabel(p.path)} title={p.path} value={p.views} bar={(p.views / maxPage) * 100} />
          )) : <p className="muted in-note">No page views yet</p>}
        </section>

        <div>
          {d.livePages?.length > 0 && (
            <section className="card pf-card">
              <h2>Open right now</h2>
              {d.livePages.map((p) => <Line key={p.path} label={pageLabel(p.path)} value={`${p.n} ${p.n === 1 ? 'person' : 'people'}`} />)}
            </section>
          )}

          {/* Every paid call to the AI: scans, Telegram tips and the owner's checks. The balance itself is in the Anthropic Console. */}
          {ai && (
            <section className="card pf-card">
              <h2>AI reads</h2>
              <p className="muted in-note">Each one is a paid AI call. A Telegram album counts one per picture.</p>
              <DayBars data={ai.daily} label="AI reads" height={130} />
              <Line label="Today" value={ai.today} />
              <Line label="This month" sub={`${ai.lastMonth} last month`} value={ai.month} />
              <Line label="Scanned slips this month" value={ai.bySource?.scan ?? 0} />
              <Line label="Telegram tips this month" value={ai.bySource?.telegram ?? 0} />
              <Line label="Your tip reader checks this month" value={ai.bySource?.selftest ?? 0} />
              <Line label="Tokens this month" value={`${tok(ai.tokensIn)} in, ${tok(ai.tokensOut)} out`} />
              <p className="muted in-foot">For the balance and cost, open the Anthropic Console, then Billing.</p>
            </section>
          )}
        </div>
      </div>

      {open && <DetailSheet metric={open} days={days} onClose={() => setOpen(null)} />}

      <p className="muted in-foot">Only you can see this page. It updates every 15 seconds.</p>
    </div>
  );
}
