import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { getCached, setCached } from '../dataCache.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useTracker } from '../context/TrackerContext.jsx';
import { usePlan } from '../usePlan.js';
import { amountParts } from '../format.js';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';
import { useCommunityUnread } from '../communityUnread.js';
import { FEATURES } from '../features.js';
import { requestRefresh } from '../refresh.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { PreviewMenuRow } from './PreviewSwitch.jsx';

// 'MilesBrown' / 'Miles Brown' -> 'MB', otherwise the first two letters.
function initialsOf(name) {
  const caps = (name || '').match(/[A-Z]/g);
  if (caps && caps.length >= 2) return caps[0] + caps[caps.length - 1];
  return (name || '?').slice(0, 2).toUpperCase();
}

// One tracker in the menu. Tap to switch to it; swipe it left to reveal a bin, tap the bin to delete
// (you're asked to confirm first). Only one row is open at a time; tapping anywhere else closes it.
const BIN_W = 76;
function TrackerRow({ t, on, stats, net, netCls, openId, setOpenId, onPick, onDelete }) {
  const [x, setX] = useState(0);        // how far the row is slid left (0 to -BIN_W)
  const [drag, setDrag] = useState(false);
  const g = useRef(null);
  const moved = useRef(false);
  const open = openId === t.id;

  // Another row opened (or this one was closed from outside): slide back.
  useEffect(() => { if (!open && !g.current) setX(0); }, [open]);
  useEffect(() => { if (open && !g.current) setX(-BIN_W); }, [open]);

  const start = (e) => {
    e.stopPropagation(); // a swipe on a tracker is for the tracker, not for closing the menu
    const p = e.touches[0];
    g.current = { x: p.clientX, y: p.clientY, base: open ? -BIN_W : 0, on: false };
    moved.current = false;
  };
  const move = (e) => {
    const s = g.current; if (!s) return;
    e.stopPropagation();
    const p = e.touches[0];
    const dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { g.current = null; return; } // scrolling the menu
      if (Math.abs(dx) < 8) return;
      s.on = true; setDrag(true); setOpenId(t.id);
    }
    moved.current = true;
    const next = s.base + dx;
    // A little give past the end, like a rubber band.
    setX(next > 0 ? next * 0.2 : next < -BIN_W ? -BIN_W + (next + BIN_W) * 0.25 : next);
  };
  const end = (e) => {
    const s = g.current; g.current = null;
    if (!s) return;
    e.stopPropagation();
    if (!s.on) return;
    setDrag(false);
    const shouldOpen = x < -BIN_W * 0.45;
    setX(shouldOpen ? -BIN_W : 0);
    setOpenId(shouldOpen ? t.id : null);
  };
  const click = () => {
    if (moved.current) { moved.current = false; return; } // that was a swipe, not a tap
    if (open) { setOpenId(null); return; }               // tapping an open row just closes it
    onPick();
  };

  return (
    <div className="trk-swipe" onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
      <button type="button" className="trk-bin" aria-label={`Delete ${t.name}`} tabIndex={open ? 0 : -1}
        style={{ opacity: Math.min(1, -x / 28), pointerEvents: open ? 'auto' : 'none' }}
        onClick={() => { setOpenId(null); onDelete(t); }}>
        <Icon name="trash" size={20} />
      </button>
      <button type="button" className={'drawer-item' + (on ? ' on' : '')} onClick={click} aria-current={on ? 'true' : undefined}
        style={{ transform: `translateX(${x}px)`, transition: drag ? 'none' : 'transform .26s cubic-bezier(.2,.8,.2,1)' }}>
        <span className="di-ic"><Icon name="layers" size={18} /></span>
        <span className="di-main">
          <span className="di-name">{t.name}</span>
          {on && stats && (
            <span className="di-sub">
              <span className={netCls}>{net}</span> · {stats.totalBets} bet{stats.totalBets === 1 ? '' : 's'}
            </span>
          )}
        </span>
        {on && <Icon name="check" size={17} className="di-check" />}
      </button>
    </div>
  );
}

// The mobile side menu (the main view; tracker edit/create sheets live in
// TrackerBar). `onClose` dismisses it; `onNewTracker` / `onManageTracker` open
// those sheets.
export default function SideMenu({ onClose, onNewTracker, onManageTracker, onDeleteTracker }) {
  const { user, logout } = useAuth();
  const { settings } = useSettings();
  const { trackers, activeId, pro, switchTo } = useTracker();
  const { ent } = usePlan();
  const navigate = useNavigate();
  const isPro = ent ? !!ent.pro : !!pro;
  // Hide the empty stand-in left after deleting your last tracker: until you make one, the menu just says "New tracker".
  const shown = trackers.filter((t) => !t.placeholder);
  const currency = settings?.currency || 'GBP';
  const staking = settings?.staking;

  // A quick read on the tracker you're in. Shown instantly from cache, then refreshed.
  const [stats, setStats] = useState(() => getCached('menuStats:' + activeId) ?? null);
  useEffect(() => {
    if (!activeId) return;
    setStats(getCached('menuStats:' + activeId) ?? null);
    let off = false;
    api.get(`/bets/stats?tracker=${activeId}`)
      .then((d) => { if (!off) { setStats(d.stats); setCached('menuStats:' + activeId, d.stats); } })
      .catch(() => {});
    return () => { off = true; };
  }, [activeId]);

  // The Telegram bot: its status decides what the menu row says (hidden if the bot is off, or for guests).
  const [tg, setTg] = useState(() => getCached('menuTg') ?? null);
  useEffect(() => {
    if (!user || user.isGuest) return undefined;
    let off = false;
    api.get('/telegram/status').then((d) => { if (!off) { setTg(d); setCached('menuTg', d); } }).catch(() => {});
    return () => { off = true; };
  }, [user]);

  const [openId, setOpenId] = useState(null); // the tracker row that's swiped open
  const unread = useCommunityUnread();
  const go = (path) => () => { onClose(); navigate(path); };
  const [confirmOut, setConfirmOut] = useState(false); // guests are asked first: their bets only live on this device
  const doSignOut = () => { onClose(); logout(); navigate('/'); };
  const signOut = () => (user?.isGuest ? setConfirmOut(true) : doSignOut());

  const net = stats ? amountParts(stats.netProfit, currency, staking, { signed: true, units: stats.netProfitU }).main : null;
  const netCls = stats && stats.netProfit > 0 ? 'pos' : stats && stats.netProfit < 0 ? 'neg' : '';
  const billing = ent?.billing;
  const trial = billing?.trialDays > 0;

  return (
    <>
      <div className="drawer-head">
        <Logo />
        <button className="sm-close" type="button" onClick={onClose} aria-label="Close menu"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
      </div>

      {/* Who you are */}
      <button type="button" className="sm-profile" onClick={go('/account')}>
        <span className="sm-avatar" aria-hidden="true">{initialsOf(user?.username)}</span>
        <span className="sm-id">
          <span className="sm-name">{user?.isGuest ? 'Guest' : user?.username}</span>
          <span className="sm-email">{user?.isGuest ? 'Tap to create your account' : user?.email}</span>
        </span>
        <span className={`badge sm-plan ${isPro ? 'won' : ''}`} style={{ textTransform: 'none' }}>{user?.isGuest ? 'Guest' : isPro ? 'Pro' : 'Free'}</span>
      </button>

      {/* Trackers */}
      {shown.length > 0 && (
        <div className="sm-section">
          <span>{shown.length > 1 ? `Your trackers · ${shown.length}` : 'Your tracker'}</span>
          <button type="button" className="sm-mini" onClick={onManageTracker}><Icon name="edit" size={13} /> Edit</button>
        </div>
      )}
      <div className="drawer-list">
        {shown.map((t) => (
          <TrackerRow key={t.id} t={t} on={t.id === activeId} stats={stats} net={net} netCls={netCls}
            openId={openId} setOpenId={setOpenId}
            onPick={() => { switchTo(t.id); onClose(); }} onDelete={onDeleteTracker} />
        ))}
        <button className="drawer-item drawer-new" type="button" onClick={onNewTracker}>
          <span className="di-ic di-ic-add"><Icon name="plus" size={17} /></span>
          <span className="di-main"><span className="di-name">New tracker</span></span>
          {!pro && shown.length >= 1 && <span className="pro-pill">Pro</span>}
        </button>
      </div>

      {/* Telegram bot: forward tips, they're tracked. Right under the trackers so it's easy to find. */}
      {tg?.enabled && !user?.isGuest && (
      <div className="drawer-list" style={{ marginTop: 10 }}>
        <button type="button" className="drawer-item" onClick={go('/account?open=telegram')}>
          <span className="di-ic"><Icon name="send" size={18} /></span>
          <span className="di-main"><span className="di-name">Telegram bot</span><span className="di-sub">{tg.linked ? 'Connected. Send tips to the bot.' : 'Tips become bets'}</span></span>
          {!tg.linked && <span className="pro-pill" style={{ background: 'var(--primary)', color: '#06210f' }}>Set up</span>}
          <Icon name="chevron" size={16} className="sm-chev" />
        </button>
      </div>
      )}

      {/* Racing: the day's horse races */}
      {FEATURES.racing && (
      <div className="drawer-list" style={{ marginTop: 10 }}>
        <button type="button" className="drawer-item" onClick={go('/racing')}>
          <span className="di-ic"><Icon name="racing" size={18} /></span>
          <span className="di-main"><span className="di-name">Racing</span><span className="di-sub">Today’s races and prices</span></span>
          <Icon name="chevron" size={16} className="sm-chev" />
        </button>
      </div>
      )}

      {/* Free bets and boosts you've been given */}
      {FEATURES.offers && (
      <div className="drawer-list" style={{ marginTop: 10 }}>
        <button type="button" className="drawer-item" onClick={go('/offers')}>
          <span className="di-ic"><Icon name="gift" size={18} /></span>
          <span className="di-main"><span className="di-name">Offers</span><span className="di-sub">Free bets and boosts</span></span>
          <Icon name="chevron" size={16} className="sm-chev" />
        </button>
      </div>
      )}

      {/* Calculators (members only; guests see a sign-up gate) */}
      <div className="drawer-list" style={{ marginTop: 10 }}>
        <button type="button" className="drawer-item" onClick={go('/calculators')}>
          <span className="di-ic"><Icon name="sliders" size={18} /></span>
          <span className="di-main"><span className="di-name">Calculators</span><span className="di-sub">Each-way, accumulator, hedge and more</span></span>
          <Icon name="chevron" size={16} className="sm-chev" />
        </button>
      </div>

      {/* Community: follow other punters (switched off for now, see features.js) */}
      {FEATURES.community && (
      <div className="drawer-list" style={{ marginTop: 10 }}>
        <button type="button" className="drawer-item" onClick={go('/community')}>
          <span className="di-ic"><Icon name="users" size={18} /></span>
          <span className="di-main"><span className="di-name">Community</span><span className="di-sub">Follow other punters</span></span>
          {unread > 0 && <span className="nav-dot" style={{ marginLeft: 0 }}>{unread > 99 ? '99+' : unread}</span>}
          <Icon name="chevron" size={16} className="sm-chev" />
        </button>
      </div>
      )}

      {/* Owner-only link to the private Insights page */}
      {user?.isAdmin && (
        <div className="drawer-list" style={{ marginTop: 10 }}>
          <button type="button" className="drawer-item" onClick={go('/admin')}>
            <span className="di-ic"><Icon name="pulse" size={18} /></span>
            <span className="di-main"><span className="di-name">Insights</span><span className="di-sub">Private stats for the site</span></span>
            <Icon name="chevron" size={16} className="sm-chev" />
          </button>
          <PreviewMenuRow />
        </div>
      )}

      {/* Go Pro (free accounts) */}
      {!isPro && (
        <button type="button" className="sm-upgrade" onClick={go('/pricing')}>
          <span className="sm-up-ic"><Icon name="zap" size={18} /></span>
          <span className="sm-up-txt">
            <strong>{trial ? `Try Pro free for ${billing.trialDays} days` : 'Go Pro'}</strong>
            <span>{billing?.priceLabel ? `${billing.priceLabel} · ` : ''}Full stats, unlimited scans, more trackers</span>
          </span>
          <Icon name="chevron" size={16} className="sm-chev" />
        </button>
      )}

      {/* Footer */}
      <div className="drawer-foot">
        <button className="drawer-link" type="button" onClick={() => { onClose(); requestRefresh(true); }}>
          <Icon name="refresh" size={19} /> Refresh app
        </button>
        <button className="drawer-link sm-logout" type="button" onClick={signOut}>
          <Icon name="logout" size={19} /> Log out
        </button>
        {confirmOut && (
          <ConfirmDialog title="Log out of guest mode?" text="You haven’t saved anything yet, so nothing will be lost. You can start again any time."
            confirmLabel="Log out" icon="logout" onConfirm={doSignOut} onCancel={() => setConfirmOut(false)} />
        )}
        <div className="sm-legal">
          <button type="button" onClick={go('/terms')}>Terms</button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={go('/privacy')}>Privacy</button>
          <span aria-hidden="true">·</span>
          <a href="https://www.begambleaware.org/" target="_blank" rel="noopener noreferrer">BeGambleAware</a>
        </div>
      </div>
    </>
  );
}
