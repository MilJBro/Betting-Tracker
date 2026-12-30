import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { consent, setConsent, fromX, trackingConfig, startAdTracking } from '../adTracking.js';

// A small, one-time question for visitors who arrive from an X ad: may we tell X when you make an account?
// Shown only when ad tracking is switched on, only to people who came from X, and only before they have an account.
export default function AdConsent() {
  const { user, loading } = useAuth();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (loading || (user && !user.isGuest)) { setShow(false); return undefined; }
    if (consent() === 'yes') { startAdTracking(); return undefined; }
    if (consent() === 'no' || !fromX()) return undefined;
    let off = false;
    trackingConfig().then((cfg) => { if (!off && cfg) setShow(true); });
    return () => { off = true; };
  }, [user, loading]);

  if (!show) return null;
  const answer = (v) => { setConsent(v); setShow(false); if (v === 'yes') startAdTracking(); };
  return (
    <div className="ad-consent" role="region" aria-label="Ad tracking">
      <p>
        You came from an X ad. May we tell X when you make an account, so its ads can find more people like you?
        Nothing about your bets or details is shared. <Link to="/privacy">Privacy</Link>
      </p>
      <div className="ad-consent-btns">
        <button type="button" className="btn-ghost btn-sm" onClick={() => answer('no')}>No thanks</button>
        <button type="button" className="btn-primary btn-sm" onClick={() => answer('yes')}>Allow</button>
      </div>
    </div>
  );
}
