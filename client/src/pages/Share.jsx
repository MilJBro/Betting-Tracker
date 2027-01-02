import { useEffect, useState } from 'react';
import { FEATURES } from '../features.js';
import { useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { applyTheme } from '../context/SettingsContext.jsx';
import { DEFAULT_THEME } from '../themes.js';
import ProfitChart from '../components/ProfitChart.jsx';
import Logo from '../components/Logo.jsx';
import PublicTop from '../components/PublicTop.jsx';
import { formatStake, formatOdds, money } from '../format.js';

const STATUS = { won: 'Won', lost: 'Lost', void: 'Void', cashout: 'Cashed out', placed: 'Placed', pending: 'Open' };
const cls = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
const day = (iso) => { const d = new Date(iso); return { n: d.getDate(), m: d.toLocaleDateString('en-GB', { month: 'short' }) }; };

export default function Share() {
  const { publicId } = useParams();
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const { user } = useAuth();
  const [follow, setFollow] = useState(null); // { following, you } when signed in
  const [followers, setFollowers] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get(`/share/public/${publicId}`)
      .then((d) => {
        setProfile(d.profile);
        applyTheme(DEFAULT_THEME);
      })
      .catch((e) => setError(e.status === 404 ? 'The link may be wrong, or the person has stopped sharing it.' : e.message));
  }, [publicId]);

  useEffect(() => {
    if (!user || !FEATURES.community) { setFollow(null); return; }
    api.get(`/community/state/${publicId}`).then((d) => setFollow(d.available ? d : null)).catch(() => setFollow(null));
  }, [publicId, user]);
  useEffect(() => { if (profile) setFollowers(profile.followers || 0); }, [profile]);

  async function toggleFollow() {
    setBusy(true);
    try {
      const d = follow.following ? await api.del(`/community/follow/${publicId}`) : await api.post(`/community/follow/${publicId}`);
      setFollow((f) => ({ ...f, following: d.following }));
      setFollowers(d.followers);
    } catch { /* leave the button as it was */ }
    setBusy(false);
  }

  if (error) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <div className="brand"><Logo /></div>
          <div className="card auth-panel">
            <h1>This record isn’t available</h1>
            <p className="muted">{error}</p>
            <p className="auth-alt"><a href="/">Go to Betbooks</a></p>
          </div>
        </div>
      </div>
    );
  }
  if (!profile) return <div className="main"><p className="muted">Loading…</p></div>;

  const { stats, currency, reveal } = profile;
  const staking = profile.staking;
  // Lead with the strongest figure they chose to share; the rest sit beside it.
  const figures = [
    reveal.profit && { label: 'Net profit', value: formatStake(stats.netProfit, currency, staking, { signed: true, units: stats.netProfitU }), tone: cls(stats.netProfit) },
    reveal.roi && { label: 'ROI', value: `${stats.roi}%`, tone: cls(stats.roi) },
    reveal.winRate && { label: 'Win rate', value: `${stats.winRate}%` },
    { label: 'Bets', value: stats.totalBets },
    reveal.stakes && stats.totalStaked != null && { label: 'Staked', value: formatStake(stats.totalStaked, currency, staking, { units: stats.totalStakedU }) },
  ].filter(Boolean);
  const [lead, ...rest] = figures;

  return (
    <div className="main share-page">
      <PublicTop label={user ? 'Back to Betbooks' : 'Track your own bets'} />
      <div className="page-head">
        <div>
          <h1>{profile.displayName}</h1>
          <p>Betting record{FEATURES.community ? `, ${followers} follower${followers === 1 ? '' : 's'}` : ''}</p>
        </div>
        {FEATURES.community && (
          <div className="follow-row">
            {follow && !follow.you && (
              <button type="button" disabled={busy} className={follow.following ? 'btn-ghost' : 'btn-primary'} onClick={toggleFollow}>
                {follow.following ? 'Following' : 'Follow'}
              </button>
            )}
            {!user && <a href="/">Sign up to follow</a>}
          </div>
        )}
      </div>

      <div className="card pf-hero">
        <div className="pf-net"><span>{lead.label}</span><b className={lead.tone}>{lead.value}</b></div>
        {rest.length > 0 && (
          <div className="pf-stats">
            {rest.map((f) => <div key={f.label}><span>{f.label}</span><b className={f.tone}>{f.value}</b></div>)}
          </div>
        )}
        {reveal.profit && stats.timeline.length >= 2 && (
          <div className="pf-chart"><ProfitChart timeline={stats.timeline} formatValue={(v) => money(v, currency, { signed: true })} /></div>
        )}
      </div>

      {stats.sportBreakdown.length > 0 && (
        <section className="card pf-card">
          <h2>By sport</h2>
          {stats.sportBreakdown.map((s) => (
            <div key={s.sport} className="sh-sport">
              <span className="sp-name"><b>{s.sport}</b><span className="muted">{s.bets} bet{s.bets === 1 ? '' : 's'}</span></span>
              <span className="sp-amt">
                {reveal.profit && <b className={cls(s.profit)}>{formatStake(s.profit, currency, staking, { signed: true, units: s.profitU })}</b>}
                {reveal.roi && (reveal.profit ? <span className="muted">{s.roi}% ROI</span> : <b className={cls(s.roi)}>{s.roi}% ROI</b>)}
              </span>
            </div>
          ))}
        </section>
      )}

      {profile.recent.length > 0 && (
        <section className="card pf-card">
          <h2>Latest bets</h2>
          {profile.recent.map((b, i) => {
            const d = day(b.placed_at);
            const stake = reveal.stakes && b.stake != null ? formatStake(b.stake, currency, staking, { units: b.stakeUnitSize > 0 ? b.stake / b.stakeUnitSize : null }) : '';
            return (
              <div key={i} className="lb-main sh-bet">
                <span className="lb-day"><b>{d.n}</b><i>{d.m}</i></span>
                <span className="lb-body">
                  <span className="lb-title">{b.selection || b.sport || 'Bet'}</span>
                  <span className="lb-meta">{[b.selection && b.sport, stake && `${stake} staked`].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="lb-pl">
                  <b className={b.status === 'won' ? 'pos' : b.status === 'lost' ? 'neg' : 'muted'}>{STATUS[b.status] || b.status}</b>
                  {b.odds ? <span className="muted">@ {formatOdds(b.odds)}</span> : null}
                </span>
              </div>
            );
          })}
        </section>
      )}

      {/* The "Powered by Betbooks" badge is removed on Pro accounts. */}
      {!profile.pro && <p className="sh-by"><a href="/">Powered by Betbooks</a></p>}
    </div>
  );
}
