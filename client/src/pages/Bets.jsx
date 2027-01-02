import { useEffect, useMemo, useRef, useState } from 'react';
import { isAccaType } from '../betTypes.js';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { usePlan } from '../usePlan.js';
import { useTracker } from '../context/TrackerContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import BetForm from '../components/BetForm.jsx';
import { useAddBet } from '../context/AddBetContext.jsx';
import BetPreview from '../components/BetPreview.jsx';
import SettleControls from '../components/SettleControls.jsx';
import SwipeDelete from '../components/SwipeDelete.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { settlePayout } from '../settle.js';
import { getCached, setCached, subscribeInvalidate } from '../dataCache.js';
import { NEED_TRACKER_MSG, promptNewTracker } from '../needTracker.js';
import { queueBet, queuedBetsFor, subscribeOffline, clearJustSent } from '../offline.js';
import Spinner from '../components/Spinner.jsx';
import GuestBanner from '../components/GuestBanner.jsx';
import { useAccountPrompt } from '../context/AccountPromptContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import Icon from '../components/Icon.jsx';
import { formatStake, formatOdds, formatDate, amountParts, unitSizeAt } from '../format.js';
import { betsToCsv, csvToBets, downloadCsv } from '../csv.js';

// Common betting sports offered in the Add-bet form's sport field so there's
// always a useful starter list. Kept in sync with the onboarding sport picks.
const COMMON_SPORTS = [
  'Football', 'Horse Racing', 'Greyhounds', 'Tennis', 'Basketball', 'Cricket',
  'Golf', 'Boxing', 'MMA / UFC', 'Rugby', 'Darts', 'Snooker',
  'American Football', 'Baseball', 'Ice Hockey', 'Motorsport', 'Esports',
];

function profitOf(b) {
  if (b.status === 'won') return (b.payout ?? b.stake * b.odds) - b.stake;
  if (b.status === 'lost') return -b.stake;
  if (b.status === 'placed') return (b.payout ?? 0) - b.stake; // each-way place part
  if (b.status === 'void' || b.status === 'cashout') return (b.payout ?? b.stake) - b.stake;
  return null;
}

// A bet's profit in units, at the unit size it was placed under (so totals stay
// right after the user changes their unit size).
function profitUnitsOf(b, staking) {
  const p = profitOf(b);
  const u = unitSizeAt(staking, b.placed_at);
  return p == null || !(u > 0) ? 0 : p / u;
}

const SETTLED = ['won', 'lost', 'void', 'cashout', 'placed'];
const STATUS_FILTERS = ['all', 'pending', 'won', 'lost', 'placed', 'void', 'cashout'];
const STATUS_NAMES = { all: 'All', pending: 'Open', won: 'Won', lost: 'Lost', placed: 'Placed', void: 'Void', cashout: 'Cashed out' };
// How many bets to show in an opened month before a "Show more" toggle.
const BET_PREVIEW = 20;
const SORTS = [
  { key: 'date', label: 'Date' },
  { key: 'stake', label: 'Stake' },
  { key: 'odds', label: 'Odds' },
  { key: 'profit', label: 'Profit' },
];

export default function Bets() {
  const { settings, update: updateSettings } = useSettings();
  const { activeId, active, hasTracker } = useTracker();
  const { ent } = usePlan();
  const toast = useToast();
  const { afterBetAdded, noteWin } = useAddBet();
  const { askForAccount } = useAccountPrompt();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  // Where to return when the Add-bet form is closed (set when opened from
  // another tab's "+"), so closing takes you back where you were.
  const returnToRef = useRef(null);
  const [serverBets, setBets] = useState(() => getCached('bets:' + activeId)?.bets ?? []);
  // Bets added while offline sit in the list (marked "Waiting to send") until they've been sent.
  const [qTick, setQTick] = useState(0);
  useEffect(() => subscribeOffline(() => setQTick((n) => n + 1)), []);
  const bets = useMemo(() => [...queuedBetsFor(activeId), ...serverBets], [serverBets, activeId, qTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const [loading, setLoading] = useState(() => !getCached('bets:' + activeId));
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [preview, setPreview] = useState(null);
  const [prefill, setPrefill] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dataMenu, setDataMenu] = useState(false);
  const [lastDate, setLastDate] = useState(''); // reuse the previous bet's date when adding several
  const csvRef = useRef(null);

  // Filtering / search / sort state
  const [status, setStatus] = useState('all');
  const [sortMenu, setSortMenu] = useState(false);
  const [search, setSearch] = useState('');
  const [sport, setSport] = useState('');
  const [bookie, setBookie] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sortBy, setSortBy] = useState('date');
  const [sortDir, setSortDir] = useState('desc');
  const [showFilters, setShowFilters] = useState(false);

  const load = () =>
    api
      .get('/bets' + (activeId ? `?tracker=${activeId}` : ''))
      .then((d) => { setBets(d.bets); setError(''); setCached('bets:' + activeId, { bets: d.bets }); clearJustSent(); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  // Show cached bets instantly (no spinner) and refresh in the background;
  // only show the spinner when there's nothing cached for this tracker yet.
  useEffect(() => {
    if (!activeId) return;
    const cached = getCached('bets:' + activeId);
    if (cached) { setBets(cached.bets); setLoading(false); } else setLoading(true);
    load();
  }, [activeId]);
  // Refresh when a bet is added from the global Add-bet overlay (a ref keeps the
  // subscribed callback pointing at the latest load without re-subscribing).
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => subscribeInvalidate(() => loadRef.current && loadRef.current()), []);

  // The mobile "+" button links here with ?new=1 to open the form directly.
  useEffect(() => {
    if (params.get('new')) {
      setEditing(null);
      if (hasTracker) setShowForm(true);
      else { toast(NEED_TRACKER_MSG, 'info'); promptNewTracker(); }
      returnToRef.current = location.state?.returnTo || null;
      params.delete('new');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const fields = settings?.fields || {};
  const oddsFormat = settings?.oddsFormat || 'decimal';
  const currency = settings?.currency || 'GBP';
  const staking = settings?.staking;
  const col = (k) => fields[k] !== false;

  // Distinct sport / bookmaker options for the dropdowns.
  const sportOptions = useMemo(
    () => [...new Set(bets.map((b) => b.sport).filter(Boolean))].sort(),
    [bets]
  );
  const bookieOptions = useMemo(
    () => [...new Set(bets.map((b) => b.bookmaker).filter(Boolean))].sort(),
    [bets]
  );
  // Sport suggestions for the Add-bet form: sports you've actually used,
  // seeded with your onboarding picks, de-duped (case-insensitive) and
  // sorted — so you only see sports you bet on.
  const sportSuggestions = useMemo(() => {
    const picked = Array.isArray(settings?.profile?.sports) ? settings.profile.sports : [];
    // A starter list so common sports (incl. horse racing) are always offered,
    // even on a fresh account. Your own additions get merged in and persist.
    const seed = [...COMMON_SPORTS, ...picked];
    const seen = new Set();
    const out = [];
    [...seed, ...bets.map((b) => b.sport)].forEach((s) => {
      const v = (s || '').trim();
      if (!v) return;
      const k = v.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push(v);
    });
    return out.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [bets, settings]);

  // Everything that matches the search, whatever its result. The tabs count these.
  const matching = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bets.filter((b) => {
      if (sport && b.sport !== sport) return false;
      if (bookie && b.bookmaker !== bookie) return false;
      if (from && b.placed_at < from) return false;
      if (to && b.placed_at > to) return false;
      if (q) {
        const hay = [b.selection, b.event, b.sport, b.bookmaker, b.tipster, b.bet_type,
          ...(b.tags || [])].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bets, search, sport, bookie, from, to]);
  const counts = useMemo(() => matching.reduce((c, b) => ({ ...c, [b.status]: (c[b.status] || 0) + 1 }), { all: matching.length }), [matching]);

  const filtered = useMemo(() => {
    const list = matching.filter((b) => status === 'all' || b.status === status);
    const dir = sortDir === 'asc' ? 1 : -1;
    const val = (b) => {
      if (sortBy === 'stake') return b.stake;
      if (sortBy === 'odds') return b.odds;
      if (sortBy === 'profit') { const p = profitOf(b); return p == null ? -Infinity : p; }
      return b.placed_at; // date
    };
    return [...list].sort((a, a2) => {
      const va = val(a), vb = val(a2);
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return 0;
    });
  }, [matching, status, sortBy, sortDir]);

  // Open bets sit in their own block at the top; the months below hold the settled ones. Sorting by anything but the
  // date gives one plain list instead.
  const groupByDay = sortBy === 'date';
  const openBets = useMemo(() => (groupByDay ? filtered.filter((b) => b.status === 'pending') : []), [filtered, groupByDay]);

  // Group the (already sorted/filtered) bets by month. Each month carries its
  // bet count and net profit; bets sit directly under it (the date shows on
  // each bet), so there's no extra day-level nesting to wade through.
  const grouped = useMemo(() => {
    const sumProfit = (list) => list.reduce((s, b) => s + (profitOf(b) || 0), 0);
    const sumProfitU = (list) => list.reduce((s, b) => s + profitUnitsOf(b, staking), 0);
    const months = new Map();
    for (const b of filtered) {
      if (b.status === 'pending') continue;
      const date = b.placed_at || '';
      const monthKey = /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : '—';
      if (!months.has(monthKey)) months.set(monthKey, []);
      months.get(monthKey).push(b);
    }
    return [...months.entries()].map(([month, list]) => ({
      month, bets: list, count: list.length, profit: sumProfit(list), profitU: sumProfitU(list),
    }));
  }, [filtered, staking]);

  // The latest month starts open and older ones folded; a search opens every month it finds something in. `flipped`
  // holds what the user has changed from that, so tapping always works.
  const [flipped, setFlipped] = useState(() => new Set());
  const [showAll, setShowAll] = useState(() => new Set());
  const toggleIn = (setter) => (key) => setter((s) => {
    const n = new Set(s);
    n.has(key) ? n.delete(key) : n.add(key);
    return n;
  });
  const toggleMonth = toggleIn(setFlipped);
  const toggleShowAll = toggleIn(setShowAll);
  const latestMonth = grouped.map((g) => g.month).filter((m) => m !== '—').sort().pop();
  const monthOpen = (m) => (m === latestMonth || !!search.trim()) !== flipped.has(m);
  // Bucket a month's (date-sorted) bets into [{ day, bets, profit }] in order.
  // Each day carries its net profit so the collapsed row can show up/down.
  const bucketByDay = (list) => {
    const out = [];
    for (const b of list) {
      const day = (b.placed_at || '').slice(0, 10);
      const last = out[out.length - 1];
      if (last && last.day === day) last.bets.push(b);
      else out.push({ day, bets: [b] });
    }
    return out.map((d) => ({
      ...d,
      profit: d.bets.reduce((s, b) => s + (profitOf(b) || 0), 0),
      profitU: d.bets.reduce((s, b) => s + profitUnitsOf(b, staking), 0),
    }));
  };

  const formatMonth = (key) => {
    if (!/^\d{4}-\d{2}$/.test(key)) return key;
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  };
  // The date column: "27" over "Sun", written once per day.
  const dayParts = (iso) => {
    if (!/^\d{4}-\d{2}-\d{2}/.test(iso || '')) return null;
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return { num: d, name: new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short' }), month: new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short' }) };
  };

  // Live totals for whatever is currently filtered.
  const summary = useMemo(() => {
    const settled = filtered.filter((b) => SETTLED.includes(b.status));
    const settledStake = settled.reduce((s, b) => s + b.stake, 0);
    // "Staked" counts settled bets only, like ROI beside it and the dashboard's Total Staked (open bets are still to be decided).
    const staked = settledStake;
    const profit = settled.reduce((s, b) => s + (profitOf(b) || 0), 0);
    const profitU = settled.reduce((s, b) => s + profitUnitsOf(b, staking), 0);
    const stakedU = settled.reduce((s, b) => { const u = unitSizeAt(staking, b.placed_at); return s + (u > 0 ? b.stake / u : 0); }, 0);
    const roi = settledStake > 0 ? (profit / settledStake) * 100 : 0;
    const wins = filtered.filter((b) => b.status === 'won').length;
    const losses = filtered.filter((b) => b.status === 'lost').length;
    const decided = wins + losses;
    const winRate = decided > 0 ? Math.round((wins / decided) * 100) : null;
    return {
      count: filtered.length,
      staked,
      stakedU,
      profit,
      profitU,
      roi: Math.round(roi * 10) / 10,
      wins,
      losses,
      winRate,
    };
  }, [filtered, staking]);

  const activeFilters = !!(sport || bookie || from || to || search.trim());
  function clearFilters() {
    setSearch(''); setSport(''); setBookie(''); setFrom(''); setTo('');
  }

  // Bulk-settle selection (pending bets only, within the current filtered view).
  // Hidden behind a "Select" mode so the default list stays clean.
  const [selected, setSelected] = useState(() => new Set());
  const [selectMode, setSelectMode] = useState(false);
  function toggleSelectMode() { setSelectMode((v) => !v); setSelected(new Set()); }
  const pendingInView = filtered.filter((b) => b.status === 'pending');
  const allSelected = pendingInView.length > 0 && pendingInView.every((b) => selected.has(b.id));
  const selectedCount = pendingInView.filter((b) => selected.has(b.id)).length;
  function toggleOne(id) {
    setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  function toggleAll() {
    setSelected((s) => {
      const n = new Set(s);
      const on = pendingInView.length > 0 && pendingInView.every((b) => s.has(b.id));
      pendingInView.forEach((b) => (on ? n.delete(b.id) : n.add(b.id)));
      return n;
    });
  }
  async function bulkSettle(status) {
    const targets = bets.filter((b) => selected.has(b.id) && b.status === 'pending' && !b._queued);
    if (!targets.length) return;
    try {
      await Promise.all(targets.map((b) => api.put(`/bets/${b.id}`, { ...b, status, payout: settlePayout(b, status) })));
      await load();
      setSelected(new Set());
      toast(`Marked ${targets.length} bet${targets.length !== 1 ? 's' : ''} ${status}`, 'success');
      if (status === 'won') noteWin();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function save(form) {
    const editingNow = editing;
    if (user?.isGuest && !editingNow) {
      // Guests can fill the form in but not save: create the account first, then the bet goes in straight away.
      askForAccount('track', {
        after: async () => {
          await api.post('/bets', { ...form, tracker_id: activeId });
          if (form.placed_at) setLastDate(form.placed_at);
          try { await load(); } catch { /* the list refreshes on the next load */ }
          setShowForm(false);
        },
      });
      throw new Error('needs an account'); // keeps the form open; the sheet is the message
    }
    try {
      if (editingNow) await api.put(`/bets/${editingNow.id}`, form);
      else await api.post('/bets', { ...form, tracker_id: activeId });
    } catch (e) {
      if (e?.network && !editingNow) {
        // No signal: keep it on this phone and send it when we're back online.
        queueBet({ ...form, tracker_id: activeId });
        toast('Saved on this phone — it’ll be added when you’re back online', 'success');
        return;
      }
      toast(e.message, 'error');
      throw e; // keep the form open so the user can retry
    }
    // The bet is saved. Everything below is best-effort — a failure here must
    // not throw back into the form and make a successful save look broken.
    toast(editingNow ? 'Bet updated' : 'Bet added', 'success');
    if (!editingNow) afterBetAdded(form, { scanned: false }); // this form has no scan, so it was typed in by hand
    if (form.placed_at) setLastDate(form.placed_at); // next new bet defaults to this date
    try { await load(); } catch (e) { /* list will refresh on next load */ }
    // Autocomplete for teams / runners / selections is derived per-sport from
    // your saved bets (see BetForm), so there's nothing extra to remember here.
  }

  const waiting = () => toast('That bet is still waiting to send. You can change it once you’re back online.');
  // Swiped-to-delete bets are confirmed with an in-app dialog.
  const [delBet, setDelBet] = useState(null);
  const [delBusy, setDelBusy] = useState(false);
  async function confirmSwipeDelete() {
    if (!delBet) return;
    setDelBusy(true);
    try {
      await api.del(`/bets/${delBet.id}`);
      setDelBet(null);
      await load();
      toast('Bet deleted');
    } catch (e) { toast(e.message, 'error'); } finally { setDelBusy(false); }
  }

  async function remove(id) {
    if (String(id).startsWith('q-')) return waiting();
    if (!confirm('Delete this bet?')) return;
    try {
      await api.del(`/bets/${id}`);
      await load();
      toast('Bet deleted');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  // Quick-settle a pending bet without opening the form. The payout is worked
  // out client-side (settlePayout) so each-way returns are correct.
  async function settle(bet, status) {
    if (bet._queued) return waiting();
    try {
      await api.put(`/bets/${bet.id}`, { ...bet, status, payout: settlePayout(bet, status) });
      await load();
      const label = { won: 'won', lost: 'lost', placed: 'placed', void: 'void' }[status] || status;
      toast(`Marked ${label}`);
      if (status === 'won') noteWin();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function openNew() {
    if (!hasTracker) { toast(NEED_TRACKER_MSG, 'info'); promptNewTracker(); return; }
    setEditing(null); setPrefill(null); setShowForm(true);
  }
  function openEdit(b) { if (b._queued) return waiting(); setEditing(b); setPrefill(null); setShowForm(true); }

  const isPro = !!ent?.pro;
  const slug = (s) => (s || 'bets').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bets';

  // Export the active tracker's bets to a CSV download. Free: your data is yours (importing is the Pro part).
  function exportCsv() {
    setDataMenu(false);
    if (!bets.length) { toast('No bets to export yet'); return; }
    const date = new Date().toISOString().slice(0, 10);
    downloadCsv(`${slug(active?.name)}-${date}.csv`, betsToCsv(bets.filter((b) => !b._queued)));
    toast(`Exported ${bets.length} bet${bets.length !== 1 ? 's' : ''}`, 'success');
  }

  // Import bets from a CSV file into the active tracker (Pro).
  async function onImportFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const { bets: parsed, skipped } = csvToBets(text);
      if (!parsed.length) {
        toast('No bets found in that file — check it has a header row with Stake / Selection columns', 'error');
        return;
      }
      const d = await api.post('/bets/import', { bets: parsed, tracker_id: activeId });
      await load();
      const extra = skipped ? ` (${skipped} row${skipped !== 1 ? 's' : ''} skipped)` : '';
      toast(`Imported ${d.imported} bet${d.imported !== 1 ? 's' : ''}${extra}`, 'success');
    } catch (err) {
      if (err.status === 402 || err.data?.upgrade) {
        toast('Importing from CSV is a Pro feature', 'info');
        navigate('/account');
      } else {
        toast(err.message || 'Import failed', 'error');
      }
    } finally {
      setImporting(false);
    }
  }

  function toggleSort(key) {
    if (sortBy === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortBy(key); setSortDir(key === 'date' ? 'desc' : 'desc'); }
  }
  const sortArrow = (key) => (sortBy === key ? (sortDir === 'asc' ? ' ↑' : ' ↓') : '');

  // One bet. Phone and desktop share this row; on a wide screen the stake, odds and profit become columns.
  // `first` writes the date beside it, `dated` puts the date in the small print instead (lists that aren't by day).
  const renderBet = (b, { first = false, dated = false, showMonth = false } = {}) => {
    const p = profitOf(b);
    const isMulti = isAccaType(b.bet_type) || b.bet_type === 'Bet builder';
    const title = (b.event && b.event.trim()) || (isMulti && b.selection) || b.selection || (col('sport') && b.sport) || b.bet_type || 'Bet';
    const meta = [
      b._queued ? (b._sent ? 'Just added' : 'Waiting to send') : null,
      ['void', 'cashout', 'placed'].includes(b.status) ? STATUS_NAMES[b.status] : null,
      dated ? formatDate(b.placed_at) : null,
      isMulti ? b.bet_type : null,
      col('selection') && b.selection && b.selection !== title ? b.selection : null,
      b.each_way ? 'Each-way' : null,
      col('bookmaker') && b.bookmaker ? b.bookmaker : null,
      col('tipster') && b.tipster ? b.tipster : null,
      col('sport') && b.sport && b.sport !== title ? b.sport : null,
    ].filter(Boolean).join(' · ');
    const pending = b.status === 'pending';
    const selecting = selectMode && pending;
    const cls = p > 0 ? 'pos' : p < 0 ? 'neg' : 'muted';
    const parts = p == null ? null : amountParts(p, currency, staking, { signed: true, at: b.placed_at });
    const stake = col('stake') ? formatStake(b.stake, currency, staking, { at: b.placed_at }) : '';
    const odds = col('odds') && Number(b.odds) > 0 ? formatOdds(b.odds, oddsFormat) : '';
    const day = dayParts(b.placed_at);
    return (
      <SwipeDelete key={b.id} solid disabled={selectMode || !!b._queued} onDelete={() => setDelBet(b)} onSettle={pending ? (st) => settle(b, st) : undefined} label="Delete bet">
        <div className={'lb' + (first ? ' lb-first' : '') + (selected.has(b.id) ? ' sel' : '')}>
          <button type="button" className="lb-main" disabled={selectMode && !pending} onClick={() => (selecting ? toggleOne(b.id) : setPreview(b))} aria-pressed={selecting ? selected.has(b.id) : undefined}>
            {selecting
              ? <span className={'lb-tick' + (selected.has(b.id) ? ' on' : '')} aria-hidden="true">{selected.has(b.id) && <Icon name="check" size={14} />}</span>
              : !dated && <span className="lb-day">{first && day && <><b>{day.num}</b><i>{showMonth ? day.month : day.name}</i></>}</span>}
            <span className="lb-body">
              <span className="lb-title">{title}{Number(b.boost) > 0 && <span className="lb-boost">+{Math.round(Number(b.boost) * 100)}%</span>}</span>
              <span className="lb-meta">{meta}</span>
            </span>
            <span className="lb-col lb-stake">{stake}</span>
            <span className="lb-col lb-odds">{odds}</span>
            <span className="lb-pl">
              {parts ? <b className={cls}>{parts.main}</b> : <b className="lb-open">{stake}</b>}
              {parts?.sub && <span className={cls}>{parts.sub}</span>}
              <span className="lb-sub">{parts ? [stake, odds && `@ ${odds}`].filter(Boolean).join(' ') : odds && `@ ${odds}`}</span>
            </span>
          </button>
          {pending && !selectMode && !b._queued && <div className="lb-settle"><SettleControls bet={b} onSettle={(s) => settle(b, s)} /></div>}
        </div>
      </SwipeDelete>
    );
  };
  // A run of bets in date order, with each date written once and (Pro) a total under any day with more than one bet.
  const renderDays = (list, showMonth) => bucketByDay(list).map(({ day, bets: dayBets, profit, profitU }) => (
    <div key={day} className="lb-daygroup">
      {dayBets.map((b, i) => renderBet(b, { first: i === 0, showMonth }))}
      {isPro && !showMonth && dayBets.length > 1 && <div className="lb-daytotal"><span>Day total</span><b className={profitClass(profit)}>{signedProfit(profit, profitU)}</b></div>}
    </div>
  ));
  const more = (key, list) => (showAll.has(key) || shown(key, list).length < list.length) && (
    <button type="button" className="lb-more" onClick={() => toggleShowAll(key)}>{showAll.has(key) ? 'Show fewer' : `Show all ${list.length}`}</button>
  );
  // The preview never stops halfway through a day, so a day's total always matches the bets above it.
  const shown = (key, list) => {
    if (showAll.has(key) || list.length <= BET_PREVIEW) return list;
    let n = BET_PREVIEW;
    if (groupByDay) while (n < list.length && (list[n].placed_at || '').slice(0, 10) === (list[n - 1].placed_at || '').slice(0, 10)) n++;
    return list.slice(0, n);
  };
  const openStake = amountParts(openBets.reduce((s, b) => s + b.stake, 0), currency, staking, {
    units: openBets.reduce((s, b) => { const u = unitSizeAt(staking, b.placed_at); return s + (u > 0 ? b.stake / u : 0); }, 0),
  }).main;

  // Group-header helpers (used for both month and day headers).
  const countLabel = (n) => `${n} bet${n !== 1 ? 's' : ''}`;
  const profitClass = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted');
  // Month/day-header profit: the main figure only (money or units per the
  // Show-as setting), so the header stays on one line.
  const signedProfit = (v, u) => amountParts(v, currency, staking, { signed: true, units: u }).main;
  const heroProfit = amountParts(summary.profit, currency, staking, { signed: true, units: summary.profitU });
  const heroStaked = amountParts(summary.staked, currency, staking, { units: summary.stakedU });

  return (
    <div className="main ledger">
      <GuestBanner />
      <div className="page-head">
        <div>
          <h1>My bets</h1>
        </div>
        <div className="row" style={{ gap: 8, position: 'relative' }}>
          <button className="btn-ghost" onClick={() => setDataMenu((v) => !v)} aria-haspopup="true" aria-expanded={dataMenu} disabled={importing}>
            <Icon name="log" size={15} /> {importing ? 'Importing…' : 'Data'}
          </button>
          <button className="btn-primary lg-add" onClick={openNew}>+ Add bet</button>
          {dataMenu && (
            <>
              <div className="csv-menu-backdrop" onClick={() => setDataMenu(false)} />
              <div className="csv-menu">
                <button type="button" onClick={exportCsv}>
                  <Icon name="log" size={15} /> Export to CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDataMenu(false);
                    if (!isPro) { toast('Importing from CSV is a Pro feature', 'info'); navigate('/account'); return; }
                    csvRef.current?.click();
                  }}
                >
                  <Icon name="log" size={15} /> Import from CSV{!isPro && <span className="pro-pill">Pro</span>}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <input ref={csvRef} type="file" accept=".csv,text/csv" onChange={onImportFile} style={{ display: 'none' }} />

      {error && <div className="error-banner">{error} <button className="btn-ghost btn-sm" onClick={() => { setLoading(true); load(); }} style={{ marginLeft: 8 }}>Retry</button></div>}

      {loading ? (
        <div className="card"><Spinner label="Loading your bets…" /></div>
      ) : bets.length === 0 ? (
        <div className="card empty">
          <div className="em"><Icon name="target" size={40} /></div>
          <h3>No bets here yet</h3>
          <p>Add your first bet to start tracking your profit and win rate.</p>
          <div className="row" style={{ marginTop: 10, justifyContent: 'center', gap: 8 }}>
            <button className="btn-primary" onClick={openNew}>+ Add bet</button>
          </div>
        </div>
      ) : (
      <>
      <div className="card lg-sum">
        <div className="lg-net">
          <span>Net profit{status !== 'all' ? ` · ${STATUS_NAMES[status]}` : ''}</span>
          <b className={profitClass(summary.profit)}>{heroProfit.main}</b>
          {heroProfit.sub && <i className={profitClass(summary.profit)}>{heroProfit.sub}</i>}
        </div>
        <div className="lg-stats">
          <div><span>ROI</span><b className={profitClass(summary.roi)}>{summary.roi}%</b></div>
          <div><span>Win rate</span><b>{summary.winRate == null ? '—' : summary.winRate + '%'}</b></div>
          <div><span>Staked</span><b>{heroStaked.main}</b></div>
        </div>
      </div>

      <div className="lg-tabs" role="group" aria-label="Show">
        {STATUS_FILTERS.filter((f) => ['all', 'pending', 'won', 'lost'].includes(f) || counts[f] || status === f).map((f) => (
          <button key={f} type="button" className={`${status === f ? 'on' : ''}${f === 'pending' && counts[f] ? ' has-open' : ''}`} aria-pressed={status === f} onClick={() => setStatus(f)}>
            {STATUS_NAMES[f]} <span>{counts[f] || 0}</span>
          </button>
        ))}
      </div>

      <div className="lg-tools">
        <label className="lg-search">
          <Icon name="search" size={16} />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search bets" aria-label="Search bets" />
        </label>
        <div className="data-menu">
          <button type="button" className="btn-ghost" onClick={() => setSortMenu((v) => !v)} aria-haspopup="true" aria-expanded={sortMenu} aria-label={`Sort by ${SORTS.find((s) => s.key === sortBy)?.label}`}>
            {SORTS.find((s) => s.key === sortBy)?.label}{sortArrow(sortBy)}
          </button>
          {sortMenu && (
            <>
              <div className="data-menu-backdrop" onClick={() => setSortMenu(false)} />
              <div className="data-menu-pop" role="menu">
                {SORTS.map((s) => (
                  <button key={s.key} role="menuitem" className={sortBy === s.key ? 'on' : ''} onClick={() => toggleSort(s.key)}>{s.label}{sortArrow(s.key)}</button>
                ))}
              </div>
            </>
          )}
        </div>
        {pendingInView.length > 0 && (
          <button type="button" className={`btn-ghost${selectMode ? ' on' : ''}`} onClick={toggleSelectMode}>{selectMode ? 'Done' : 'Select'}</button>
        )}
      </div>

      {(selectMode || selectedCount > 0) && (
        <div className="bulk-bar">
          <span className="bulk-count">{selectedCount} selected</span>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn-ghost btn-sm" onClick={toggleAll}>{allSelected ? 'None' : 'All'}</button>
            <button className="btn-ghost btn-sm settle-win" onClick={() => bulkSettle('won')} disabled={selectedCount === 0}>Won</button>
            <button className="btn-ghost btn-sm settle-loss" onClick={() => bulkSettle('lost')} disabled={selectedCount === 0}>Lost</button>
            <button className="btn-ghost btn-sm" onClick={() => bulkSettle('void')} disabled={selectedCount === 0}>Void</button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="card empty">
          <h3>{search.trim() ? 'No bets match your search' : `No ${STATUS_NAMES[status].toLowerCase()} bets`}</h3>
          <button className="btn-ghost btn-sm" onClick={() => { setStatus('all'); clearFilters(); }} style={{ marginTop: 8 }}>Show all bets</button>
        </div>
      ) : !groupByDay ? (
        <div className="card lg-list">
          {shown('flat', filtered).map((b) => renderBet(b, { dated: true }))}
          {more('flat', filtered)}
        </div>
      ) : (
        <>
          {openBets.length > 0 && (
            <div className="card lg-list">
              <div className="lg-head"><h2>Open</h2><span className="muted">{countLabel(openBets.length)}</span><span className="lg-amt muted">{openStake} staked</span></div>
              {renderDays(shown('open', openBets), true)}
              {more('open', openBets)}
            </div>
          )}
          {grouped.length > 0 && (
            <div className="card lg-list">
              {grouped.map((mo) => {
                const isOpen = monthOpen(mo.month);
                return (
                  <section key={mo.month} className="lg-month">
                    <button type="button" className="lg-head" aria-expanded={isOpen} onClick={() => toggleMonth(mo.month)}>
                      <h2>{formatMonth(mo.month)}</h2><span className="muted">{countLabel(mo.count)}</span>
                      <b className={`lg-amt ${profitClass(mo.profit)}`}>{signedProfit(mo.profit, mo.profitU)}</b>
                      <Icon name="chevron" size={16} className="lg-chev" style={{ transform: isOpen ? 'rotate(180deg)' : 'none' }} />
                    </button>
                    {isOpen && <>{renderDays(shown(mo.month, mo.bets))}{more(mo.month, mo.bets)}</>}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}
      </>
      )}

      {delBet && (
        <ConfirmDialog title="Delete this bet?" text="This bet will be removed for good, and it’ll no longer count in your stats."
          busy={delBusy} onConfirm={confirmSwipeDelete} onCancel={() => setDelBet(null)} />
      )}

      {preview && (
        <BetPreview
          bet={preview}
          currency={currency}
          staking={staking}
          oddsFormat={oddsFormat}
          profit={profitOf(preview)}
          onEdit={() => { openEdit(preview); setPreview(null); }}
          onDelete={() => { const id = preview.id; setPreview(null); remove(id); }}
          onClose={() => setPreview(null)}
        />
      )}

      {showForm && (
        <BetForm
          initial={editing || prefill}
          isEdit={!!editing}
          fields={fields}
          staking={staking}
          currency={currency}
          oddsFormat={oddsFormat}
          defaults={settings?.defaults}
          tipsterFirst={!!settings?.profile?.trackingStyle?.includes('tipster')}
          bookmakers={bookieOptions}
          sports={sportSuggestions}
          bets={bets}
          defaultDate={lastDate}
          onSetUnitSize={(v) => updateSettings({ staking: { ...settings.staking, unitSize: v } })}
          onToggleField={(k, v) => updateSettings({ fields: { ...settings.fields, [k]: v } })}
          onSetDefault={(k, v) => updateSettings({ defaults: { ...settings.defaults, [k]: v } })}
          onSave={save}
          onClose={() => {
            setShowForm(false);
            setPrefill(null);
            const back = returnToRef.current;
            returnToRef.current = null;
            if (back && back !== '/bets') navigate(back);
          }}
        />
      )}
    </div>
  );
}
