import { useEffect, useRef, useState } from 'react';
import { FEATURES } from '../features.js';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { api, setToken, getToken } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useTracker } from '../context/TrackerContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { usePlan } from '../usePlan.js';
import { getCached, setCached } from '../dataCache.js';
import { saveFile } from '../download.js';
import { amountParts, currencySymbol, formatDate, formatStake, money, units } from '../format.js';
import Icon from '../components/Icon.jsx';
import Toggle from '../components/Toggle.jsx';
import CheckoutModal from '../components/CheckoutModal.jsx';
import InstallStatus from '../components/InstallStatus.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import SharingSettings from '../components/SharingSettings.jsx';
import TelegramSettings from '../components/TelegramSettings.jsx';
import PushSettings from '../components/PushSettings.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { PreviewToggle } from '../components/PreviewSwitch.jsx';
import { useAccountPrompt } from '../context/AccountPromptContext.jsx';

const PRO_FEATURE_LABELS = [
  'Full stats & analytics — breakdowns, filters, best win, worst loss & streaks',
  'Unlimited AI bet scans and Telegram tip reads (fair use)',
  'Multiple trackers (one per tipster or strategy)',
  'CSV import & a share page with no badge',
];

const RANGE_OPTS = [
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: '90d', label: 'Last 90 days' },
  { key: 'ytd', label: 'This year' },
  { key: 'all', label: 'All time' },
];
const CURRENCY_OPTS = [
  { key: 'GBP', label: 'GBP (£)' },
  { key: 'USD', label: 'USD ($)' },
  { key: 'EUR', label: 'EUR (€)' },
  { key: 'AUD', label: 'A$ (AUD)' },
  { key: 'CAD', label: 'C$ (CAD)' },
];
// Accent colours the user can theme their app with. All are bright enough to
// carry the near-black button text and read well on the dark UI.
const ACCENTS = [
  { name: 'Green', value: '#22c55e' },
  { name: 'Blue', value: '#3b82f6' },
  { name: 'Violet', value: '#8b5cf6' },
  { name: 'Cyan', value: '#06b6d4' },
  { name: 'Amber', value: '#f59e0b' },
  { name: 'Rose', value: '#f43f5e' },
  { name: 'Pink', value: '#ec4899' },
  { name: 'Teal', value: '#14b8a6' },
  { name: 'Indigo', value: '#6366f1' },
  { name: 'Lime', value: '#84cc16' },
];
const STAKE_OPTS = [
  { key: 'currency', label: 'Money' },
  { key: 'units', label: 'Units' },
  { key: 'both', label: 'Both' },
];
// Quick picks for what 1 unit is worth (in the account currency).

const ODDS_OPTS = [
  { key: 'decimal', label: 'Decimal' },
  { key: 'fractional', label: 'Fractional' },
  { key: 'american', label: 'American' },
];

// Two-letter avatar initials: prefer the capital letters in the name
// ("MilesBrown" / "Miles Brown" -> "MB"), else the first two characters.
function initialsOf(name) {
  const caps = (name || '').match(/[A-Z]/g);
  if (caps && caps.length >= 2) return caps[0] + caps[caps.length - 1];
  return (name || '?').slice(0, 2).toUpperCase();
}

// A settings row that opens in place. `value` is the current choice, so most things can be read without opening them.
function SetCard({ id, icon, title, desc, value, badge, open, onToggle, children }) {
  return (
    <div id={id ? 'set-' + id : undefined} className={`set-item${open ? ' open' : ''}`} style={{ scrollMarginTop: 80 }}>
      <button type="button" className="set-line" onClick={onToggle} aria-expanded={open}>
        <Icon name={icon} size={18} />
        <span className="set-line-txt"><strong>{title}</strong>{desc && <span className="muted">{desc}</span>}</span>
        {badge}
        {value && <span className="set-val">{value}</span>}
        <Icon name="chevron" size={16} className={`sr-chev ${open ? 'open' : ''}`} />
      </button>
      {open && <div className="set-body">{children}</div>}
    </div>
  );
}

// A titled card of settings rows.
function SetGroup({ title, children }) {
  return <section className="set-group"><h2>{title}</h2><div className="card">{children}</div></section>;
}

// What a guest sees instead of the full account page: how to keep their bets, or log in to an account they already have.
function GuestAccount() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { askForAccount } = useAccountPrompt();
  const [confirmOut, setConfirmOut] = useState(false);
  return (
    <div className="main">
      <div className="page-head"><div><h1>You</h1><p>You’re using Betbooks as a guest.</p></div></div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h2 style={{ margin: '0 0 6px', fontSize: 19 }}>Start tracking your bets</h2>
        <p className="muted" style={{ margin: '0 0 14px', fontSize: 14, lineHeight: 1.5 }}>Create a free account to start tracking bets. They’re kept safe, you can log in from any device, and you unlock scanning, reminders and Pro.</p>
        <button type="button" className="btn-primary" style={{ width: '100%' }} onClick={() => askForAccount('saved')}>Create free account</button>
        <button type="button" className="st-never" style={{ display: 'block', margin: '12px auto 0' }} onClick={() => askForAccount('login')}>I already have an account</button>
      </div>
      <button type="button" className="btn-ghost" style={{ width: '100%' }} onClick={() => setConfirmOut(true)}>Log out</button>
      {confirmOut && (
        <ConfirmDialog title="Log out of guest mode?" text="You haven’t saved anything yet, so nothing will be lost. You can start again any time."
          confirmLabel="Log out" icon="logout" onConfirm={() => { logout(); navigate('/'); }} onCancel={() => setConfirmOut(false)} />
      )}
    </div>
  );
}

export default function Account() {
  const { user } = useAuth();
  return user?.isGuest ? <GuestAccount /> : <MemberAccount />;
}

function MemberAccount() {
  const { user, logout, refreshUser } = useAuth();
  const { settings, update } = useSettings();
  const { activeId } = useTracker();
  const { ent, refresh: refreshPlan } = usePlan();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const signOut = () => { logout(); navigate('/'); };

  const [info, setInfo] = useState(() => getCached('accountInfo') ?? null);
  const [stats, setStats] = useState(() => getCached('accountStats:' + activeId)?.stats ?? null);
  const [planMsg, setPlanMsg] = useState('');
  const [planBusy, setPlanBusy] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [expanded, setExpanded] = useState(null); // which settings row is open
  const [tg, setTg] = useState(null); // Telegram bot status (null until loaded; enabled=false hides the card)
  useEffect(() => { api.get('/telegram/status').then(setTg).catch(() => {}); }, []);
  const [tipsEmail, setTipsEmail] = useState(null); // tips & reminder emails on/off (null until loaded)
  const billing = ent?.billing;
  const isPro = ent ? !!ent.pro : user?.plan === 'pro';
  const email = user?.email || info?.email || '';
  const username = user?.username || info?.username || '';
  const joined = user?.created_at || info?.created_at;

  const currency = settings?.currency || 'GBP';
  const staking = settings?.staking;

  // ---- Units ----------------------------------------------------------------
  // The unit size is edited as text so typing feels natural ("1.", "12.5"); a
  // valid positive number is saved after a short pause, on blur, or on Enter.
  // Saving updates the shared settings straight away, so every stake and profit
  // figure in the app re-renders in the new unit size without a reload.
  const [unitText, setUnitText] = useState(() => String(staking?.unitSize ?? ''));
  const unitFocused = useRef(false);
  const unitTimer = useRef(null);
  const latest = useRef({});
  latest.current = { staking, update };
  useEffect(() => { if (!unitFocused.current) setUnitText(String(staking?.unitSize ?? '')); }, [staking?.unitSize]);
  useEffect(() => () => clearTimeout(unitTimer.current), []);
  const unitNumber = (text) => { const n = Number(text); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };
  const commitUnit = (text) => {
    const n = unitNumber(text);
    const { staking: st, update: up } = latest.current;
    if (n == null || n === Number(st?.unitSize)) return;
    const d = new Date();
    const unitFrom = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    // New size applies from today; the server keeps the earlier sizes for past bets.
    up({ staking: { ...st, unitSize: n, unitFrom } });
  };
  const [confirmAll, setConfirmAll] = useState(false);
  const applyToAll = () => {
    const { staking: st, update: up } = latest.current;
    up({ staking: { ...st, unitScope: 'all' } });
    setConfirmAll(false);
  };
  const onUnitType = (text) => {
    setUnitText(text);
    clearTimeout(unitTimer.current);
    unitTimer.current = setTimeout(() => commitUnit(text), 600);
  };
  const onUnitBlur = () => {
    unitFocused.current = false;
    clearTimeout(unitTimer.current);
    if (unitNumber(unitText) != null) commitUnit(unitText);
    else setUnitText(String(latest.current.staking?.unitSize ?? '')); // invalid: put back the saved value
  };
  const unitDraft = unitNumber(unitText);
  const unitShown = unitDraft ?? (Number(staking?.unitSize) || 0);
  const toggle = (key) => setExpanded((e) => (e === key ? null : key));
  // Settings cards start closed and open when tapped. A plan message (e.g. coming
  // back from checkout) opens the Plan card so it isn't hidden.
  // `?open=display,sharing` (from the side menu and Home) opens those cards and scrolls to the first.
  const [openSets, setOpenSets] = useState(() => {
    const want = (new URLSearchParams(window.location.search).get('open') || '').split(',').filter(Boolean);
    return Object.fromEntries(want.map((k) => [k, true]));
  });
  useEffect(() => {
    const want = (params.get('open') || '').split(',').filter(Boolean);
    const first = want[0];
    if (!first) return;
    setOpenSets((o) => ({ ...o, ...Object.fromEntries(want.map((k) => [k, true])) }));
    const t = setTimeout(() => document.getElementById('set-' + first)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
    return () => clearTimeout(t);
  }, [params]);
  const toggleSet = (key) => setOpenSets((o) => ({ ...o, [key]: !o[key] }));
  const isOpen = (key) => !!openSets[key] || (key === 'plan' && !!planMsg);
  // Compact joined date so it fits the stat tile (e.g. "13 Sep 26"). Force a
  // 3-letter month — some locales render "Sept" for September, which is wide
  // enough to overflow the narrow stat column.
  const joinedShort = joined
    ? (() => {
        const jd = new Date(joined);
        const mon = jd.toLocaleDateString('en-GB', { month: 'short' }).replace('.', '').slice(0, 3);
        return `${jd.getDate()} ${mon} ${String(jd.getFullYear()).slice(2)}`;
      })()
    : '—';

  // Returning from Stripe Checkout (?upgrade=success|cancelled).
  useEffect(() => {
    const u = params.get('upgrade');
    if (!u) return;
    if (u === 'success') { setPlanMsg('Welcome to Pro — thanks for subscribing! It can take a few seconds to activate.'); refreshPlan(); }
    else if (u === 'cancelled') setPlanMsg('Checkout cancelled — no charge was made.');
    params.delete('upgrade');
    setParams(params, { replace: true });
  }, [params, setParams, refreshPlan]);

  // Back from Stripe (checkout or the portal): pull the latest subscription so
  // the Plan card shows the right dates straight away, and again whenever Pro
  // has no dates yet (an account that subscribed before we stored them).
  const subKnown = !!ent?.subscription;
  const planLoaded = !!ent;
  useEffect(() => {
    const back = params.get('billing') === 'updated';
    if (back) { params.delete('billing'); setParams(params, { replace: true }); }
    if (!planLoaded || !isPro || !billing?.enabled || ent?.comped) return;
    if (back || !subKnown) api.post('/billing/sync').then(() => refreshPlan()).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planLoaded, isPro, billing?.enabled]);
  // Coming back to the tab after managing the subscription in the portal tab.
  useEffect(() => {
    if (!isPro || !billing?.enabled || ent?.comped) return;
    const onVis = () => {
      if (document.visibilityState === 'visible') api.post('/billing/sync').then(() => refreshPlan()).catch(() => {});
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [isPro, billing?.enabled, ent?.comped, refreshPlan]);

  useEffect(() => {
    api.get('/auth/email-prefs').then((d) => setTipsEmail(!!d.tips)).catch(() => {});
  }, []);
  async function setTips(on) {
    setTipsEmail(on); // optimistic
    try { await api.put('/auth/email-prefs', { tips: on }); }
    catch { setTipsEmail(!on); toast('Could not save that. Please try again.', 'error'); }
  }

  useEffect(() => {
    api.get('/auth/me').then((d) => { setInfo(d.user); setCached('accountInfo', d.user); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!activeId) return;
    api.get('/bets/stats?tracker=' + activeId).then((d) => {
      setStats(d.stats); setCached('accountStats:' + activeId, { stats: d.stats });
    }).catch(() => {});
  }, [activeId]);

  // ---- Plan / billing ------------------------------------------------------
  async function setPlanDev(plan) {
    setPlanBusy(true); setPlanMsg('');
    try { await api.post('/plan/dev-set', { plan }); await refreshPlan(); }
    catch (err) { setPlanMsg(err.status === 403 ? 'Paid plans are coming soon — checkout isn’t wired up yet.' : err.message); }
    finally { setPlanBusy(false); }
  }
  function startCheckout() { setPlanMsg(''); setShowCheckout(true); }
  async function openPortal() {
    setPlanBusy(true); setPlanMsg('');
    // Open Stripe in a SEPARATE browser view rather than navigating the app's
    // own view (that leaves iOS with a mis-sized view on return). Pre-open
    // synchronously so it isn't treated as a blocked popup.
    const win = window.open('', '_blank');
    try {
      const d = await api.post('/billing/portal');
      if (win) win.location.href = d.url;
      else { try { localStorage.setItem('bt_stripe_return', String(Date.now())); } catch {} window.location.href = d.url; }
    } catch (err) {
      try { win?.close(); } catch {}
      setPlanMsg(err.message || 'Could not open the billing portal.');
    } finally { setPlanBusy(false); }
  }
  const sub = ent?.subscription;
  const subDate = sub?.endsAt
    ? new Date(sub.endsAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    : '';
  // One plain sentence about where the subscription stands.
  const subLine = !sub || !subDate ? '' : sub.cancelling
    ? `Cancelled. You keep Pro until ${subDate}, then you’ll move to Free. You won’t be charged again.`
    : sub.trialing
      ? `Free trial ends ${subDate}${billing?.priceLabel ? `, then ${billing.priceLabel}` : ''}. Cancel any time before then and you won’t be charged.`
      : sub.status === 'past_due'
        ? `Your last payment didn’t go through. Update your card before ${subDate} to keep Pro.`
        : `Renews ${subDate}.`;
  const doUpgrade = () => (billing?.enabled ? startCheckout() : setPlanDev('pro'));

  // ---- Edit display name ---------------------------------------------------
  const [nameEdit, setNameEdit] = useState(false);
  const [nameVal, setNameVal] = useState('');
  const [nameBusy, setNameBusy] = useState(false);
  function openNameEdit() { setNameVal(username); setNameEdit(true); }
  async function saveName(e) {
    e?.preventDefault();
    const name = nameVal.trim();
    if (!name || name === username) { setNameEdit(false); return; }
    setNameBusy(true);
    try {
      await api.post('/auth/profile', { username: name });
      await refreshUser();
      setInfo((i) => (i ? { ...i, username: name } : i));
      setNameEdit(false);
      toast('Name updated', 'success');
    } catch (err) { toast(err.message || 'Could not update your name', 'error'); }
    finally { setNameBusy(false); }
  }

  // ---- Change password -----------------------------------------------------
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwMsg, setPwMsg] = useState(null);
  const [pwBusy, setPwBusy] = useState(false);
  async function changePassword(e) {
    e.preventDefault();
    setPwMsg(null);
    if (pw.next !== pw.confirm) return setPwMsg({ type: 'err', text: 'New passwords do not match' });
    setPwBusy(true);
    try {
      const d = await api.post('/auth/change-password', { currentPassword: pw.current, newPassword: pw.next });
      setToken(d.token);
      setPw({ current: '', next: '', confirm: '' });
      setPwMsg({ type: 'ok', text: 'Password updated. Other devices have been signed out.' });
    } catch (err) { setPwMsg({ type: 'err', text: err.message }); }
    finally { setPwBusy(false); }
  }

  // ---- Data & danger zone --------------------------------------------------
  const [confirming, setConfirming] = useState(false);
  const [delPw, setDelPw] = useState('');
  const [delErr, setDelErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmEverywhere, setConfirmEverywhere] = useState(false);
  async function logoutEverywhere() {
    try { await api.post('/auth/logout-all'); } catch {}
    signOut();
  }
  async function exportData() {
    try {
      const res = await fetch('/api/auth/export', { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!res.ok) return toast('Export failed. Please try again.', 'error');
      const blob = await res.blob();
      await saveFile('betbooks-export.json', blob, 'application/json');
    } catch {
      toast('Export failed. Please try again.', 'error');
    }
  }
  async function deleteAccount(e) {
    e.preventDefault();
    setDelErr(''); setBusy(true);
    try { await api.del('/auth/account', { password: delPw }); signOut(); }
    catch (err) { setDelErr(err.message); setBusy(false); }
  }

  const accent = settings?.theme?.primary || '#22c55e';
  const profitCls = stats && stats.netProfit > 0 ? 'pos' : stats && stats.netProfit < 0 ? 'neg' : '';

  return (
    <div className="main acct">
      {/* Profile hero */}
      <div className="card acct-hero">
        <div className="ah-top">
          <div className="ah-avatar" role="img" aria-label="Avatar">
            {initialsOf(username)}
            <button type="button" className="ah-avatar-edit" onClick={openNameEdit} aria-label="Edit name"><Icon name="edit" size={13} /></button>
          </div>
          <div className="ah-id">
            {nameEdit ? (
              <form className="ah-name-edit" onSubmit={saveName}>
                <input value={nameVal} onChange={(e) => setNameVal(e.target.value)} maxLength={40} autoFocus aria-label="Display name" />
                <button type="submit" className="btn-primary btn-sm" disabled={nameBusy}>{nameBusy ? '…' : 'Save'}</button>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setNameEdit(false)}>Cancel</button>
              </form>
            ) : (
              <>
                <div className="ah-name">{username}</div>
                <div className="ah-email">{email}</div>
                <div className="ah-chips">
                  <span className={`badge ${isPro ? 'won' : ''}`} style={{ textTransform: 'none' }}>{isPro ? 'Pro' : 'Free'}</span>
                  <InstallStatus />
                </div>
              </>
            )}
          </div>
        </div>

        <div className="ah-stats">
          <div><span className="k">Profit</span><span className={`v ${profitCls}`}>{stats ? amountParts(stats.netProfit, currency, staking, { signed: true, units: stats.netProfitU }).main : '—'}</span></div>
          <div><span className="k">Win rate</span><span className="v">{stats ? `${stats.winRate}%` : '—'}</span></div>
          <div><span className="k">Bets</span><span className="v">{stats ? stats.totalBets : '—'}</span></div>
          <div><span className="k">Joined</span><span className="v">{joinedShort}</span></div>
        </div>
      </div>

      <div className="set-cols">
        <div>
        <SetGroup title="Betting">
      {/* Telegram: forward tips to the bot, first in the list because it's the headline feature */}
      {tg?.enabled && (
        <SetCard id="telegram" icon="send" title="Telegram" desc={tg.linked ? '' : 'Send tips and slips to the bot'} value={!tg.linked ? 'Set up' : tg.missed > 0 ? '' : 'Connected'}
          badge={tg.missed > 0 ? <span className="badge" style={{ textTransform: 'none', background: 'color-mix(in srgb, var(--loss) 20%, transparent)', color: 'var(--loss)' }}>{tg.missed} missed</span> : null}
          open={isOpen('telegram')} onToggle={() => toggleSet('telegram')}>
          <TelegramSettings onChange={setTg} />
        </SetCard>
      )}
      {/* Units */}
      <SetCard id="units" icon="coins" title="Units" value={Number(staking?.unitSize) > 0 ? `1u = ${money(staking.unitSize, currency)}` : 'Not set'} open={isOpen('units')} onToggle={() => toggleSet('units')}>

        <div className="set-subhead">Show stakes &amp; profit as<span className="muted">Applies everywhere in the app</span></div>
        <div className="seg-group" style={{ marginBottom: 6 }}>
          {STAKE_OPTS.map((o) => (
            <button key={o.key} type="button" className={`seg ${(staking?.mode || 'currency') === o.key ? 'on' : ''}`}
              onClick={() => update({ staking: { ...staking, mode: o.key } })}>{o.label}</button>
          ))}
        </div>

        <div className="set-subhead" style={{ marginTop: 14 }}>1 unit equals<span className="muted">Used to turn money into units</span></div>
        <div className="input-prefix" style={{ maxWidth: 170 }}>
          <span className="input-prefix-sym">{currencySymbol(currency)}</span>
          <input
            id="unit-size" type="number" inputMode="decimal" min="0.01" step="0.01"
            value={unitText} aria-label="1 unit equals" aria-invalid={unitText !== '' && unitDraft == null}
            onFocus={() => { unitFocused.current = true; }}
            onChange={(e) => onUnitType(e.target.value)}
            onBlur={onUnitBlur}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          />
        </div>
        {unitText !== '' && unitDraft == null && (
          <div className="muted" style={{ fontSize: 12.5, marginTop: 6, color: 'var(--loss)' }}>Enter an amount above zero.</div>
        )}

        <p className="muted" style={{ fontSize: 12.5, margin: '12px 0 0' }}>
          {unitShown > 0
            ? <>Example: a {money(25, currency)} stake is <strong style={{ color: 'var(--text)' }}>{units(25 / unitShown)}</strong>, and {money(60, currency, { signed: true })} profit is <strong style={{ color: 'var(--text)' }}>{units(60 / unitShown, { signed: true })}</strong>.</>
            : 'Set an amount above to see units.'}
        </p>
        <p className="muted" style={{ fontSize: 12.5, margin: '6px 0 0' }}>
          Changing this updates your figures straight away. The new size applies to bets from today on, and your past bets keep the unit size they were placed under, so your record doesn't change.
        </p>
        {(staking?.unitHistory?.length ?? 0) > 1 && (
          <div className="unit-hist" style={{ marginTop: 14 }}>
            <div className="set-subhead" style={{ marginTop: 0 }}>Your unit sizes<span className="muted">Each bet uses the size from the day it was placed</span></div>
            <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'grid', gap: 6, fontSize: 13.5 }}>
              {staking.unitHistory.map((e, i, all) => (
                <li key={(e.from || 'start') + e.size} className="row spread">
                  <strong>1u = {money(e.size, currency)}</strong>
                  <span className="muted">
                    {i === 0 ? `up to ${formatDate(all[1].from)}` : i === all.length - 1 ? `from ${formatDate(e.from)}` : `${formatDate(e.from)} – ${formatDate(all[i + 1].from)}`}
                  </span>
                </li>
              ))}
            </ul>
            {!confirmAll ? (
              <button type="button" className="btn-ghost" style={{ marginTop: 12 }} onClick={() => setConfirmAll(true)}>
                Use {money(staking.unitSize, currency)} for all past bets too
              </button>
            ) : (
              <div className="card" style={{ marginTop: 12, padding: 12 }}>
                <p style={{ margin: '0 0 10px', fontSize: 13.5 }}>
                  This re-expresses every past bet at 1u = {money(staking.unitSize, currency)}. Your pounds don't change, but past unit figures will. Continue?
                </p>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn-primary" onClick={applyToAll}>Yes, change all</button>
                  <button type="button" className="btn-ghost" onClick={() => setConfirmAll(false)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        )}
      </SetCard>
      {/* App preferences */}
      <SetCard id="app" icon="gear" title="Betting defaults" value={`${ODDS_OPTS.find((x) => x.key === (settings?.oddsFormat || 'decimal'))?.label}, ${currency}`} open={isOpen('app')} onToggle={() => toggleSet('app')}>

        <div className="pref-row">
          <span className="sr-ic"><Icon name="calendar" size={17} /></span>
          <span className="pref-label">Default time range</span>
          <select className="pref-select" value={settings?.defaultRange || 'all'} onChange={(e) => update({ defaultRange: e.target.value })}>
            {RANGE_OPTS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
        </div>
        <div className="pref-row">
          <span className="sr-ic"><Icon name="coins" size={17} /></span>
          <span className="pref-label">Currency</span>
          <select className="pref-select" value={currency} onChange={(e) => update({ currency: e.target.value })}>
            {CURRENCY_OPTS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </div>
        <div className="pref-row">
          <span className="sr-ic"><Icon name="target" size={17} /></span>
          <span className="pref-label">Odds format</span>
          <select className="pref-select" value={settings?.oddsFormat || 'decimal'} onChange={(e) => update({ oddsFormat: e.target.value })}>
            {ODDS_OPTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </div>
      </SetCard>
        </SetGroup>
        <SetGroup title="App">
      {/* Display preferences */}
      <SetCard id="display" icon="monitor" title="Appearance" value={<>{(settings?.theme?.mode || 'dark') === 'light' ? 'Light' : 'Dark'}<i className="set-dot" style={{ background: accent }} /></>} open={isOpen('display')} onToggle={() => toggleSet('display')}>

        <div className="set-subhead">Theme</div>
        <div className="seg-group" style={{ marginBottom: 6, maxWidth: 260 }}>
          {[{ k: 'dark', label: 'Dark' }, { k: 'light', label: 'Light' }].map((o) => (
            <button key={o.k} type="button" className={`seg ${(settings?.theme?.mode || 'dark') === o.k ? 'on' : ''}`}
              onClick={() => update({ theme: { ...settings.theme, mode: o.k } })}>{o.label}</button>
          ))}
        </div>

        <div className="set-subhead" style={{ marginTop: 14 }}>Accent colour<span className="muted">Personalise the highlight colour across your app</span></div>
        <div className="swatch-row">
          {ACCENTS.map((c) => (
            <button
              key={c.value}
              type="button"
              className={`swatch ${accent.toLowerCase() === c.value.toLowerCase() ? 'on' : ''}`}
              style={{ background: c.value }}
              onClick={() => update({ theme: { ...settings.theme, primary: c.value } })}
              aria-label={c.name}
              title={c.name}
            >
              {accent.toLowerCase() === c.value.toLowerCase() && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      </SetCard>
      {/* Notifications on this device */}
      <SetCard id="notifications" icon="bell" title="Notifications" desc="Reminders on this device" open={isOpen('notifications')} onToggle={() => toggleSet('notifications')}>
        <PushSettings />
      </SetCard>
      {/* Emails: account emails (password resets etc.) always send; tips/reminders can be switched off */}
      <SetCard id="emails" icon="mail" title="Emails" value={tipsEmail === null ? '' : tipsEmail ? 'Tips and reminders' : 'Account only'} open={isOpen('emails')} onToggle={() => toggleSet('emails')}>
        {tipsEmail === null ? (
          <div className="muted" style={{ fontSize: 13 }}>Loading…</div>
        ) : (
          <Toggle label="Tips and reminders" description="An occasional nudge to keep your bets up to date. Account emails, like password resets, are always sent." checked={tipsEmail} onChange={setTips} />
        )}
      </SetCard>
      {/* Sharing & community: public page, and the community directory */}
      <SetCard id="sharing" icon="share" title={FEATURES.community ? 'Sharing & community' : 'Sharing'} desc="Your public page" open={isOpen('sharing')} onToggle={() => toggleSet('sharing')}>
        <SharingSettings />
      </SetCard>
        </SetGroup>
        </div>
        <div>
        <SetGroup title="Account">
      {/* Account settings */}
      <SetCard id="account" icon="account" title="Your details" desc="Name, email and password" open={isOpen('account')} onToggle={() => toggleSet('account')}>

        <button type="button" className="set-row" onClick={() => toggle('personal')}>
          <span className="sr-ic"><Icon name="account" size={17} /></span>
          <div className="sr-txt"><strong>Personal information</strong><span className="muted">Name and email</span></div>
          <Icon name="chevron" size={16} className={`sr-chev ${expanded === 'personal' ? 'open' : ''}`} />
        </button>
        {expanded === 'personal' && (
          <div className="set-panel">
            <div className="row spread"><span className="muted">Name</span><span className="row" style={{ gap: 8 }}><strong>{username}</strong><button type="button" className="linklike" onClick={openNameEdit}>Edit</button></span></div>
            <div className="row spread" style={{ marginTop: 8 }}><span className="muted">Email</span><strong>{email}</strong></div>
            {joined && <div className="row spread" style={{ marginTop: 8 }}><span className="muted">Member since</span><strong>{formatDate(joined)}</strong></div>}
          </div>
        )}

        <button type="button" className="set-row" onClick={() => toggle('password')}>
          <span className="sr-ic"><Icon name="lock" size={17} /></span>
          <div className="sr-txt"><strong>Change password</strong><span className="muted">Keep your account secure</span></div>
          <Icon name="chevron" size={16} className={`sr-chev ${expanded === 'password' ? 'open' : ''}`} />
        </button>
        {expanded === 'password' && (
          <div className="set-panel">
            {pwMsg && <div className={pwMsg.type === 'ok' ? 'success-banner' : 'error-banner'}>{pwMsg.text}</div>}
            <form onSubmit={changePassword}>
              <div className="field">
                <label>Current password</label>
                <PasswordInput value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" ariaLabel="Current password" required />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>New password</label>
                  <PasswordInput value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} placeholder="At least 8 characters" autoComplete="new-password" ariaLabel="New password" required />
                </div>
                <div className="field">
                  <label>Confirm new password</label>
                  <PasswordInput value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" ariaLabel="Confirm new password" required />
                </div>
              </div>
              <button type="submit" className="btn-primary" disabled={pwBusy}>{pwBusy ? 'Updating…' : 'Update password'}</button>
            </form>
          </div>
        )}
      </SetCard>
      {/* Plan & billing — kept a clear, standard route so cancelling stays
          easy to find (as the law and Stripe require), just not the most
          prominent thing on the page. */}
      <SetCard id="plan" icon="trophy" title="Plan and billing" desc={isPro ? (ent?.comped ? '' : sub?.cancelling && subDate ? `Pro until ${subDate}` : 'Manage or cancel') : 'See what Pro adds'} value={isPro ? 'Pro' : 'Free'} open={isOpen('plan')} onToggle={() => toggleSet('plan')}>
        {planMsg && <div className="muted" style={{ fontSize: 13, margin: '4px 2px 8px' }}>{planMsg}</div>}
        {!isPro ? (
          <div style={{ padding: '4px 2px 2px' }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>
              {billing?.trialDays > 0
                ? <>Try Pro free for {billing.trialDays} days{billing?.priceLabel ? <span className="muted" style={{ fontWeight: 500 }}> · then {billing.priceLabel}</span> : ''}</>
                : <>Upgrade to Pro{billing?.priceLabel ? <span className="muted" style={{ fontWeight: 500 }}> · {billing.priceLabel}</span> : ''}</>}
            </div>
            <ul className="muted" style={{ margin: '0 0 12px', paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
              {PRO_FEATURE_LABELS.map((f) => <li key={f}>{f}</li>)}
            </ul>
            <button className="btn-primary" onClick={doUpgrade} disabled={planBusy || !ent}>
              {planBusy ? 'Working…' : billing?.trialDays > 0 ? `Start ${billing.trialDays}-day free trial` : 'Upgrade to Pro'}
            </button>
          </div>
        ) : (
          <div style={{ padding: '2px 2px' }}>
            {ent?.comped ? (
              <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>Pro is switched on for your owner account. There’s nothing to manage or pay.</div>
            ) : (<>
            {subLine && <div className="muted" style={{ fontSize: 13, lineHeight: 1.5, margin: '0 0 10px' }}>{subLine}</div>}
            {billing?.enabled ? (
              <button className="btn-ghost btn-sm" onClick={openPortal} disabled={planBusy}>{planBusy ? 'Working…' : sub?.cancelling ? 'Resume or manage' : 'Manage or cancel'}</button>
            ) : (
              <button className="btn-ghost btn-sm" onClick={() => setPlanDev('free')} disabled={planBusy}>Switch back to Free</button>
            )}
            </>)}
          </div>
        )}
      </SetCard>
      {/* Data & security */}
      <SetCard id="data" icon="lock" title="Data and security" desc="Export, or log out everywhere" open={isOpen('data')} onToggle={() => toggleSet('data')}>
        <div className="tog-row"><span className="sr-ic"><Icon name="log" size={17} /></span>
          <div className="sr-txt"><strong>Export my data</strong><span className="muted">All your bets and settings as JSON</span></div>
          <button className="btn-ghost btn-sm" onClick={exportData}>Export</button>
        </div>
        <div className="tog-row"><span className="sr-ic"><Icon name="logout" size={17} /></span>
          <div className="sr-txt"><strong>Log out everywhere</strong><span className="muted">Sign out of all devices</span></div>
          <button className="btn-ghost btn-sm" onClick={() => setConfirmEverywhere(true)}>Log out all</button>
        </div>
      </SetCard>
      {confirmEverywhere && (
        <ConfirmDialog title="Log out everywhere?" text="You’ll be signed out of every device, including this one. You can log back in any time."
          confirmLabel="Log out all" icon="logout" onConfirm={logoutEverywhere} onCancel={() => setConfirmEverywhere(false)} />
      )}
      {/* Owner only: see the app exactly as a free user does */}
      {user?.isAdmin && (
        <SetCard id="preview" icon="eye" title="View as a free user" desc="Owner only" value={ent?.preview ? 'On' : 'Off'} open={isOpen('preview')} onToggle={() => toggleSet('preview')}>
          <PreviewToggle />
        </SetCard>
      )}
        </SetGroup>
        <SetGroup title="Support">
      {/* Responsible gambling */}
      <SetCard id="rg" icon="target" title="Responsible gambling" desc="Free, confidential support" open={isOpen('rg')} onToggle={() => toggleSet('rg')}>
        <div className="stack" style={{ gap: 8, marginTop: 4 }}>
          <a className="row spread" href="https://www.begambleaware.org/" target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', color: 'inherit' }}>
            <span style={{ fontWeight: 600 }}>BeGambleAware</span><span className="muted" style={{ fontSize: 13 }}>Advice & support →</span>
          </a>
          <a className="row spread" href="https://www.gamcare.org.uk/" target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', color: 'inherit', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <span style={{ fontWeight: 600 }}>GamCare</span><span className="muted" style={{ fontSize: 13 }}>Live chat & forum →</span>
          </a>
          <a className="row spread" href="https://www.gamstop.co.uk/" target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', color: 'inherit', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <span style={{ fontWeight: 600 }}>GAMSTOP</span><span className="muted" style={{ fontSize: 13 }}>Self-exclude from betting sites →</span>
          </a>
          <a className="row spread" href="tel:08088020133" style={{ textDecoration: 'none', color: 'inherit', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <span style={{ fontWeight: 600 }}>National Gambling Helpline</span><span className="muted" style={{ fontSize: 13 }}>0808 8020 133 →</span>
          </a>
        </div>
        <p className="muted" style={{ fontSize: 12, marginBottom: 0, marginTop: 12 }}>You must be 18+ to gamble. When the fun stops, stop.</p>
      </SetCard>
        </SetGroup>
        <div className="card set-end">
      <button type="button" className="set-line" onClick={signOut}>
        <Icon name="logout" size={18} />
        <span className="set-line-txt"><strong>Log out</strong></span>
      </button>
      <div className={`set-item${confirming ? ' open' : ''}`}>
        <button type="button" className="set-line danger" onClick={() => { setConfirming(!confirming); setDelPw(''); setDelErr(''); }} aria-expanded={confirming}>
          <Icon name="trash" size={18} />
          <span className="set-line-txt"><strong>Delete account</strong></span>
        </button>
        {confirming && <div className="set-body"><form onSubmit={deleteAccount}>
            <p style={{ marginTop: 0, fontSize: 14 }}>This permanently removes your account and every bet in it. It can’t be undone. Enter your password to confirm.</p>
            {delErr && <div className="error-banner">{delErr}</div>}
            <div className="field">
              <PasswordInput value={delPw} onChange={(e) => setDelPw(e.target.value)} placeholder="Your password" autoComplete="current-password" ariaLabel="Password" required />
            </div>
            <div className="row">
              <button type="button" className="btn-ghost" onClick={() => { setConfirming(false); setDelPw(''); setDelErr(''); }}>Cancel</button>
              <button type="submit" className="btn-danger" disabled={busy}>{busy ? 'Deleting…' : 'Permanently delete'}</button>
            </div>
          </form></div>}
      </div>
        </div>
        </div>
      </div>

      <p className="muted" style={{ textAlign: 'center', fontSize: 12, marginTop: 20 }}>
        <Link to="/terms" style={{ color: 'inherit' }}>Terms</Link> ·{' '}
        <Link to="/privacy" style={{ color: 'inherit' }}>Privacy</Link>
      </p>

      {showCheckout && <CheckoutModal publishableKey={billing?.publishableKey} onClose={() => setShowCheckout(false)} />}
    </div>
  );
}
