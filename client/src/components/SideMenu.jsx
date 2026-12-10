import { useEffect, useState } from 'react';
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
import { requestRefresh } from '../refresh.js';

// 'MilesBrown' / 'Miles Brown' -> 'MB', otherwise the first two letters.
function initialsOf(name) {
  const caps = (name || '').match(/[A-Z]/g);
  if (caps && caps.length >= 2) return caps[0] + caps[caps.length - 1];
  return (name || '?').slice(0, 2).toUpperCase();
}

// The mobile side menu (the main view; tracker edit/create sheets live in
// TrackerBar). `onClose` dismisses it; `onNewTracker` / `onManageTracker` open
// those sheets.
export default function SideMenu({ onClose, onNewTracker, onManageTracker }) {
  const { user, logout } = useAuth();
  const { settings } = useSettings();
  const { trackers, activeId, pro, switchTo } = useTracker();
  const { ent } = usePlan();
  const navigate = useNavigate();
  const isPro = ent ? !!ent.pro : !!pro;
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

  const unread = useCommunityUnread();
  const go = (path) => () => { onClose(); navigate(path); };
  const signOut = () => { onClose(); logout(); navigate('/'); };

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
          <span className="sm-name">{user?.username}</span>
          <span className="sm-email">{user?.email}</span>
        </span>
        <span className={`badge sm-plan ${isPro ? 'won' : ''}`} style={{ textTransform: 'none' }}>{isPro ? 'Pro' : 'Free'}</span>
      </button>

      {/* Trackers */}
      <div className="sm-section">
        <span>{trackers.length > 1 ? `Your trackers · ${trackers.length}` : 'Your tracker'}</span>
        <button type="button" className="sm-mini" onClick={onManageTracker}><Icon name="edit" size={13} /> Edit</button>
      </div>
      <div className="drawer-list">
        {trackers.map((t) => {
          const on = t.id === activeId;
          return (
            <button key={t.id} type="button" className={'drawer-item' + (on ? ' on' : '')} onClick={() => { switchTo(t.id); onClose(); }} aria-current={on ? 'true' : undefined}>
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
          );
        })}
        <button className="drawer-item drawer-new" type="button" onClick={onNewTracker}>
          <span className="di-ic di-ic-add"><Icon name="plus" size={17} /></span>
          <span className="di-main"><span className="di-name">New tracker</span></span>
          {!pro && <span className="pro-pill">Pro</span>}
        </button>
      </div>

      {/* Make it yours + share */}
      <div className="drawer-list" style={{ marginTop: 10 }}>
        <button type="button" className="drawer-item" onClick={go('/account?open=display,app')}>
          <span className="di-ic"><Icon name="sliders" size={18} /></span>
          <span className="di-main"><span className="di-name">Customise</span><span className="di-sub">Theme, colours, currency, odds</span></span>
          <Icon name="chevron" size={16} className="sm-chev" />
        </button>
        <button type="button" className="drawer-item" onClick={go('/account?open=sharing')}>
          <span className="di-ic"><Icon name="share" size={18} /></span>
          <span className="di-main"><span className="di-name">Sharing</span><span className="di-sub">Your public page and listing</span></span>
          <Icon name="chevron" size={16} className="sm-chev" />
        </button>
      </div>

      {/* Community: follow other punters */}
      <div className="drawer-list" style={{ marginTop: 10 }}>
        <button type="button" className="drawer-item" onClick={go('/community')}>
          <span className="di-ic"><Icon name="users" size={18} /></span>
          <span className="di-main"><span className="di-name">Community</span><span className="di-sub">Follow other punters</span></span>
          {unread > 0 && <span className="nav-dot" style={{ marginLeft: 0 }}>{unread > 99 ? '99+' : unread}</span>}
          <Icon name="chevron" size={16} className="sm-chev" />
        </button>
      </div>

      {/* Owner-only link to the private Insights page */}
      {user?.isAdmin && (
        <div className="drawer-list" style={{ marginTop: 10 }}>
          <button type="button" className="drawer-item" onClick={go('/admin')}>
            <span className="di-ic"><Icon name="pulse" size={18} /></span>
            <span className="di-main"><span className="di-name">Insights</span><span className="di-sub">Private stats for the site</span></span>
            <Icon name="chevron" size={16} className="sm-chev" />
          </button>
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
