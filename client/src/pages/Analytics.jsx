import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer, AreaChart, Area, CartesianGrid, ReferenceLine, XAxis, YAxis, Tooltip,
} from 'recharts';
import { api } from '../api.js';
import { useSettings } from '../context/SettingsContext.jsx';
import { useTracker } from '../context/TrackerContext.jsx';
import Spinner from '../components/Spinner.jsx';
import Icon from '../components/Icon.jsx';
import { getCached, setCached, subscribeInvalidate } from '../dataCache.js';
import { useAddBet } from '../context/AddBetContext.jsx';
import { usePlan } from '../usePlan.js';
import { money, units, formatStake, amountParts } from '../format.js';

const BLANK_FILTERS = { from: '', to: '', sport: '', tipster: '' };

const RANGES = [
  { key: '7d', label: 'Last 7 days', days: 7 },
  { key: '30d', label: 'Last 30 days', days: 30 },
  { key: '90d', label: 'Last 90 days', days: 90 },
  { key: 'ytd', label: 'This year' },
  { key: 'all', label: 'All time' },
];

// Local YYYY-MM-DD (avoids the UTC shift toISOString would introduce near midnight).
const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// The applied from/to filters for a named range preset.
function rangeToFilters(key) {
  const f = { ...BLANK_FILTERS };
  if (key === 'ytd') f.from = `${new Date().getFullYear()}-01-01`;
  else {
    const r = RANGES.find((x) => x.key === key);
    if (r?.days) { const d = new Date(); d.setDate(d.getDate() - (r.days - 1)); f.from = isoLocal(d); }
  }
  return f;
}

// One line per sport, bookmaker and so on. Every bar starts from the same £0 line: losses run left, wins run right.
function SplitRows({ rows, currency, staking }) {
  const hi = Math.max(0, ...rows.map((r) => r.profit));
  const lo = Math.min(0, ...rows.map((r) => r.profit));
  const span = hi - lo || 1;
  const zero = (-lo / span) * 100;
  return (
    <div className="sp-rows">
      {rows.map((r) => {
        const w = (Math.abs(r.profit) / span) * 100;
        return (
          <div key={r.label} className="sp-row">
            <span className="sp-name"><b>{r.label}</b><span className="muted">{r.bets} bet{r.bets === 1 ? '' : 's'}, {r.winRate}% won</span></span>
            <span className="sp-bar" aria-hidden="true">
              <i className="sp-zero" style={{ left: `${zero}%` }} />
              <i className={r.profit >= 0 ? 'w' : 'l'} style={{ left: `${r.profit >= 0 ? zero : zero - w}%`, width: `${w}%` }} />
            </span>
            <span className="sp-amt">
              <b className={r.profit > 0 ? 'pos' : r.profit < 0 ? 'neg' : 'muted'}>{formatStake(r.profit, currency, staking, { signed: true, units: r.profitU })}</b>
              <span className="muted">{r.roi}% ROI</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

// What Pro shows, with the amounts hidden: their own sports, bookmakers and tipsters, blurred.
function PerfPreview({ groups, onUnlock }) {
  return (
    <div className="card pv-card">
      <div className="pv-body" aria-hidden="true">
        {groups.slice(0, 2).map((g) => (
          <div key={g.key} className="pv-group">
            <div className="pv-title">{g.title}</div>
            {g.rows.map((r) => (
              <div key={r.label} className="pv-row">
                <div className="pv-head"><span className="pv-label">{r.label}<i> · {r.bets} bet{r.bets === 1 ? '' : 's'}</i></span><span className="pv-amt">{r.sign === 'loss' ? '-' : '+'}£••.••</span></div>
                <div className="bar"><i className={'pv-bar pv-' + r.sign} style={{ width: `${r.width}%` }} /></div>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="pv-veil">
        <Icon name="lock" size={20} />
        <strong>See exactly where you win and lose</strong>
        <button type="button" className="btn-primary btn-sm" onClick={onUnlock}>Unlock with Pro</button>
      </div>
    </div>
  );
}

export default function Analytics() {
  const { settings } = useSettings();
  const { activeId } = useTracker();
  const { openAddBet } = useAddBet();
  const { ent } = usePlan();
  const navigate = useNavigate();
  // Open on the user's preferred default window (You → App preferences), Pro only.
  const defaultRange = settings?.defaultRange || 'all';
  const [filters, setFilters] = useState(() => rangeToFilters(defaultRange));
  const [range, setRange] = useState(defaultRange);
  const cacheKey = 'analytics:' + activeId + ':' + JSON.stringify(filters);
  const [a, setA] = useState(() => getCached(cacheKey)?.a ?? null);
  const [meta, setMeta] = useState(() => getCached(cacheKey)?.meta ?? { pro: false, options: { sports: [], tipsters: [], bookmakers: [] } });
  const [loading, setLoading] = useState(() => !getCached(cacheKey));
  const [showFilters, setShowFilters] = useState(false);
  const [breakTab, setBreakTab] = useState('sport');
  const [recentMode, setRecentMode] = useState('30d');

  const currency = settings?.currency || 'GBP';
  const staking = settings?.staking;
  const unitSize = Number(staking?.unitSize) || 0;
  // The dedicated "Units" row is always useful when a unit size is set; the
  // money/units figures elsewhere follow the Show-as setting via amountParts.
  const showUnits = unitSize > 0;
  const ap = (v, opts) => amountParts(v, currency, staking, opts);

  const load = useCallback(() => {
    const q = new URLSearchParams();
    if (activeId) q.set('tracker', activeId);
    Object.entries(filters).forEach(([k, v]) => { if (v) q.set(k, v); });
    const qs = q.toString();
    const key = 'analytics:' + activeId + ':' + JSON.stringify(filters);
    return api.get('/bets/analytics' + (qs ? `?${qs}` : '')).then((d) => {
      const m = { pro: d.pro, options: d.options };
      setA(d.analytics);
      setMeta(m);
      setCached(key, { a: d.analytics, meta: m });
    });
  }, [filters, activeId]);

  useEffect(() => {
    if (!activeId) return;
    if (ent && !ent.pro) { setLoading(false); return; } // locked — don't fetch
    const cached = getCached(cacheKey);
    if (cached) { setA(cached.a); setMeta(cached.meta); }
    load().finally(() => setLoading(false));
  }, [load, activeId, cacheKey, ent]);
  useEffect(() => subscribeInvalidate(() => load()), [load]);

  // Free accounts: a blurred taste of the breakdowns, built from their own bets (names and direction only, no amounts).
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!activeId || !ent || ent.pro) return;
    let off = false;
    api.get(`/bets/analytics/preview?tracker=${activeId}`).then((d) => { if (!off) setPreview(d); }).catch(() => {});
    return () => { off = true; };
  }, [activeId, ent]);

  const setFilter = (k, v) => setFilters((f) => ({ ...f, [k]: v }));
  const applyRange = (key) => {
    setRange(key);
    const r = rangeToFilters(key);
    setFilters((f) => ({ ...f, from: r.from, to: r.to }));
  };

  // Analytics is a Pro feature — free accounts see an upgrade wall. The
  // dashboard's headline numbers (profit, ROI, win rate, chart) stay free.
  if (ent && !ent.pro) {
    return (
      <div className="main perf">
        <div className="perf-head"><h1>Performance</h1></div>
        {preview?.available && <PerfPreview groups={preview.groups} onUnlock={() => navigate('/pricing')} />}
        <div className="card analytics-lock">
          <h2>Unlock your full stats</h2>
          <p className="muted">Go beyond the dashboard headlines and see exactly where your edge is.</p>
          <ul className="al-list">
            <li><Icon name="check" size={14} /> Profit &amp; win rate by sport, bookmaker &amp; tipster</li>
            <li><Icon name="check" size={14} /> Date-range filters &amp; custom windows</li>
            <li><Icon name="check" size={14} /> Winning &amp; losing streaks and biggest moves</li>
            <li><Icon name="check" size={14} /> Bankroll growth over time</li>
          </ul>
          <button type="button" className="btn-primary" onClick={() => navigate('/pricing')}>See Pro plans</button>
          <p className="muted" style={{ fontSize: 12, marginTop: 12, marginBottom: 0 }}>
            Your profit, ROI &amp; win rate on the dashboard stay free.
          </p>
        </div>
      </div>
    );
  }

  if (loading) return <div className="main perf"><Spinner /></div>;

  const pro = meta.pro;
  const anyFilter = Boolean(filters.sport || filters.tipster);
  const rangeLabel = RANGES.find((r) => r.key === range)?.label || 'All time';

  // ---- Header (range + filters) --------------------------------------------
  const header = (
    <div className="perf-head">
      <h1>Performance</h1>
      <div className="perf-controls">
        {pro ? (
          <label className="range-pill">
            <select value={range} onChange={(e) => applyRange(e.target.value)}>
              {RANGES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
            <Icon name="chevron" size={14} />
          </label>
        ) : (
          <Link to="/account" className="range-pill as-link">
            <Icon name="calendar" size={15} />
            <span>All time</span>
            <Icon name="lock" size={14} />
          </Link>
        )}
        {pro ? (
          <button type="button" className={`icon-btn ${showFilters || anyFilter ? 'on' : ''}`} onClick={() => setShowFilters((s) => !s)} aria-label="Filters">
            <Icon name="sliders" size={18} />
          </button>
        ) : (
          <Link to="/account" className="icon-btn" aria-label="Filters"><Icon name="sliders" size={18} /></Link>
        )}
      </div>
    </div>
  );

  const filterPanel = pro && showFilters && (
    <div className="card" style={{ marginBottom: 16, padding: 14 }}>
      <div className="row spread" style={{ marginBottom: 10 }}>
        <h3 className="section-title" style={{ margin: 0 }}>Filter by</h3>
        {anyFilter && <button className="btn-ghost btn-sm" onClick={() => setFilters((f) => ({ ...f, sport: '', tipster: '' }))}>Clear</button>}
      </div>
      <div className="grid-2">
        <div className="field" style={{ margin: 0 }}>
          <label>Sport</label>
          <select value={filters.sport} onChange={(e) => setFilter('sport', e.target.value)}>
            <option value="">All sports</option>
            {meta.options.sports.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label>Tipster</label>
          <select value={filters.tipster} onChange={(e) => setFilter('tipster', e.target.value)}>
            <option value="">All tipsters</option>
            {meta.options.tipsters.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>
    </div>
  );

  const hasData = a && a.overall.bets > 0;
  if (!hasData) {
    return (
      <div className="main perf">
        {header}
        {filterPanel}
        <div className="card empty">
          <div className="em"><Icon name="analytics" size={40} /></div>
          <h3>{(anyFilter || range !== 'all') ? 'No settled bets in this range' : 'No settled bets yet'}</h3>
          <p>{(anyFilter || range !== 'all') ? 'Nothing matches your current view — widen the range or clear the filters.' : "Once you've settled a few bets, your trends and breakdowns show up here."}</p>
          {(anyFilter || range !== 'all')
            ? <button className="btn-primary" onClick={() => { setFilters(BLANK_FILTERS); setRange('all'); }} style={{ display: 'inline-block', marginTop: 10 }}>Clear filters</button>
            : <button type="button" onClick={() => openAddBet()} className="btn-primary" style={{ display: 'inline-block', marginTop: 10 }}>+ Add a bet</button>}
        </div>
      </div>
    );
  }

  const o = a.overall;
  const pcls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const avgStake = o.bets ? o.staked / o.bets : 0;
  const avgStakeU = o.bets ? (o.stakedU || 0) / o.bets : 0;

  // Hero primary/secondary figures.
  const heroBig = ap(o.profit, { signed: true, units: o.profitU }).main;
  const heroSub = ap(o.profit, { signed: true, units: o.profitU }).sub;

  // Cumulative daily trend for the hero sparkline.
  let run = 0;
  const trend = (a.daily || []).map((d) => { run += d.profit; return { date: d.date, cum: Number(run.toFixed(2)) }; });
  // Green above £0, red below. The line and the fill cover different heights, so each needs its own £0 point.
  const cums = trend.map((d) => d.cum);
  const split = (top, low) => (top <= 0 ? 0 : low >= 0 ? 1 : top / (top - low));
  const zeroLine = split(Math.max(...cums), Math.min(...cums));
  const zeroFill = split(Math.max(0, ...cums), Math.min(0, ...cums));
  const shortDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  // Breakdown dimensions (only those with data).
  const breakdowns = [
    a.bySport?.length ? { key: 'sport', label: 'Sport', rows: a.bySport.map((s) => ({ ...s, label: s.sport })) } : null,
    a.byBookmaker?.length ? { key: 'bookmaker', label: 'Bookmaker', rows: a.byBookmaker.map((s) => ({ ...s, label: s.bookmaker })) } : null,
    a.byOddsBand?.length ? { key: 'odds', label: 'Odds', rows: a.byOddsBand.map((x) => ({ ...x, label: x.band })) } : null,
    a.byDay?.some((d) => d.bets > 0) ? { key: 'day', label: 'Weekday', rows: a.byDay.filter((d) => d.bets > 0).map((d) => ({ ...d, label: d.day })) } : null,
    a.byTipster?.length ? { key: 'tipster', label: 'Tipster', rows: a.byTipster.map((t) => ({ ...t, label: t.tipster })) } : null,
  ].filter(Boolean);
  const activeBreak = breakdowns.find((b) => b.key === breakTab) || breakdowns[0];

  // Wins/losses bar + units bar fills.
  const decisive = o.wins + o.losses;
  const winFill = decisive ? (o.wins / decisive) * 100 : 0;

  // ---- Profit by day ------------- ------------------------------------------
  const dailyMap = new Map((a.daily || []).map((d) => [d.date, d]));
  let squares;
  if (recentMode === 'all') {
    squares = (a.daily || []).map((d) => ({ key: d.date, entry: d, label: '' }));
  } else {
    const n = recentMode === '7d' ? 7 : 30;
    squares = [];
    const today = new Date();
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(today); d.setDate(today.getDate() - i);
      const key = isoLocal(d);
      squares.push({ key, entry: dailyMap.get(key), label: n === 7 ? d.toLocaleDateString(undefined, { weekday: 'short' }) : '' });
    }
  }
  const dayMax = Math.max(1, ...squares.map((s) => Math.max(0, s.entry?.profit || 0)));
  const dayMin = Math.min(-1, ...squares.map((s) => Math.min(0, s.entry?.profit || 0)));
  const daySpan = dayMax - dayMin;

  return (
    <div className="main perf">
      {header}
      {filterPanel}

      {/* The headline: profit, how it got there, and the rates behind it. */}
      <div className="card pf-hero">
        <div className="pf-net">
          <span>Net profit</span>
          <b className={pcls(o.profit)}>{heroBig}</b>
          {heroSub && <i className={pcls(o.profit)}>{heroSub}</i>}
        </div>
        <div className="pf-stats">
          <div><span>ROI</span><b className={pcls(o.roi)}>{o.roi}%</b></div>
          <div><span>Win rate</span><b>{o.winRate}%</b></div>
          <div><span>Avg stake</span><b>{formatStake(avgStake, currency, staking, { units: avgStakeU })}</b></div>
          <div><span>Settled</span><b>{o.bets}</b></div>
        </div>
        {trend.length >= 2 && (
          <div className="pf-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend} margin={{ top: 8, right: 4, bottom: 0, left: -12 }}>
                <defs>
                  <linearGradient id="pfLine" x1="0" y1="0" x2="0" y2="1">
                    <stop offset={zeroLine} stopColor="var(--win)" /><stop offset={zeroLine} stopColor="var(--loss)" />
                  </linearGradient>
                  <linearGradient id="pfFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset={0} stopColor="var(--win)" stopOpacity={0.3} /><stop offset={zeroFill} stopColor="var(--win)" stopOpacity={0.04} />
                    <stop offset={zeroFill} stopColor="var(--loss)" stopOpacity={0.04} /><stop offset={1} stopColor="var(--loss)" stopOpacity={0.3} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--border)" strokeOpacity={0.55} vertical={false} />
                <XAxis dataKey="date" stroke="var(--muted)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={shortDate} minTickGap={40} />
                <YAxis stroke="var(--muted)" fontSize={11} tickLine={false} axisLine={false} width={46} />
                <Tooltip
                  contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text)', fontSize: 12 }}
                  labelFormatter={shortDate}
                  formatter={(v) => [money(v, currency, { signed: true }), 'Profit']}
                />
                <ReferenceLine y={0} stroke="var(--text)" strokeOpacity={0.55} />
                <Area type="monotone" dataKey="cum" stroke="url(#pfLine)" strokeWidth={2.25} fill="url(#pfFill)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Where the profit and loss comes from. */}
      {activeBreak && (
        <section className="card pf-card">
          <h2>Where you win and lose</h2>
          <div className="lg-tabs" role="group" aria-label="Break down by">
            {breakdowns.map((b) => (
              <button key={b.key} type="button" className={activeBreak.key === b.key ? 'on' : ''} aria-pressed={activeBreak.key === b.key} onClick={() => setBreakTab(b.key)}>{b.label}</button>
            ))}
          </div>
          <SplitRows rows={activeBreak.rows} currency={currency} staking={staking} />
        </section>
      )}

      <div className="pf-two">
        {/* Results: won against lost, runs and extremes. */}
        <section className="card pf-card">
          <h2>Results</h2>
          <div className="pf-wl">
            <div><span><b>{o.wins}</b> won</span><span><b>{o.losses}</b> lost</span></div>
            {decisive > 0 && <div className="pf-wlbar" aria-hidden="true"><i style={{ width: `${winFill}%` }} /></div>}
          </div>
          <dl className="pf-list">
            {showUnits && <div><dt>Profit in units</dt><dd className={pcls(o.profit)}>{units(o.profitU || 0, { signed: true })}</dd></div>}
            <div><dt>Biggest win</dt><dd className="pos">{ap(a.biggestWin, { signed: true, units: a.biggestWinU }).main}</dd></div>
            <div><dt>Biggest loss</dt><dd className="neg">{ap(a.biggestLoss, { signed: true, units: a.biggestLossU }).main}</dd></div>
            <div><dt>Longest winning run</dt><dd>{a.streaks.longestWin} bet{a.streaks.longestWin === 1 ? '' : 's'}</dd></div>
            <div><dt>Longest losing run</dt><dd>{a.streaks.longestLoss} bet{a.streaks.longestLoss === 1 ? '' : 's'}</dd></div>
          </dl>
        </section>

        {/* Profit by day: up for a winning day, down for a losing one. */}
        <section className="card pf-card pf-daycard">
          <div className="pf-cardhead">
            <h2>Profit by day</h2>
            <div className="pf-pick" role="group" aria-label="Days shown">
              {['7d', '30d', 'all'].map((m) => (
                <button key={m} type="button" className={recentMode === m ? 'on' : ''} aria-pressed={recentMode === m} onClick={() => setRecentMode(m)}>{m === '7d' ? '7 days' : m === '30d' ? '30 days' : 'All'}</button>
              ))}
            </div>
          </div>
          <div className={`pf-days m${recentMode}`}>
            <i className="pf-dayzero" style={{ top: `${(dayMax / daySpan) * 100}%` }} />
            {squares.map((s) => {
              const v = s.entry?.profit || 0;
              return (
                <span key={s.key} className="pf-day" title={s.entry ? `${shortDate(s.key)}: ${money(v, currency, { signed: true })}` : `${shortDate(s.key)}: no settled bets`}>
                  {s.entry && <i className={v > 0 ? 'w' : v < 0 ? 'l' : 'f'} style={{ top: `${((v > 0 ? dayMax - v : dayMax) / daySpan) * 100}%`, height: `${(Math.abs(v) / daySpan) * 100}%` }} />}
                </span>
              );
            })}
          </div>
          <div className="pf-daylabs">
            {recentMode === '7d' ? squares.map((s) => <span key={s.key}>{s.label}</span>)
              : squares.length > 0 && <><span>{shortDate(squares[0].key)}</span><span>{recentMode === '30d' ? 'Today' : shortDate(squares[squares.length - 1].key)}</span></>}
          </div>
        </section>
      </div>
    </div>
  );
}
