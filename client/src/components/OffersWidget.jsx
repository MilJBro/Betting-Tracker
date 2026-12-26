import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { getCached, setCached } from '../dataCache.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { money } from '../format.js';
import Icon from './Icon.jsx';

// Home-screen widget: the free bets and boosts you have, and whether any are about to run out.
export default function OffersWidget() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const [data, setData] = useState(() => getCached('offers') ?? null);
  useEffect(() => {
    if (user?.isGuest) return;
    api.get('/offers').then((d) => { setData(d); setCached('offers', d); }).catch(() => {});
  }, [user?.isGuest]);

  const s = data?.summary;
  const currency = settings?.currency || 'GBP';
  return (
    <div className="card perf-card">
      <div className="perf-card-head static">
        <span className="pch-title"><Icon name="gift" size={17} /> Free bets &amp; boosts</span>
        <Link to="/offers" className="muted" style={{ fontSize: 13, fontWeight: 700 }}>Open</Link>
      </div>
      {!s || s.activeCount === 0 ? (
        <p className="muted" style={{ margin: '4px 2px', fontSize: 14 }}>
          {user?.isGuest ? 'Create an account to keep track of your free bets and boosts.' : 'Nothing saved yet. Add your free bets and boosts so none run out unused.'}
        </p>
      ) : (
        <div className="of-summary" style={{ marginBottom: 0 }}>
          <div><span>Free bets to use</span><b>{money(s.freeBetTotal, currency)}</b></div>
          <div><span>Active offers</span><b>{s.activeCount}</b></div>
          <div className={s.expiringSoon ? 'of-hot' : ''}><span>Running out soon</span><b>{s.expiringSoon}</b></div>
        </div>
      )}
    </div>
  );
}
