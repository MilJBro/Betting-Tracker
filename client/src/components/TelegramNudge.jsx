import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import Icon from './Icon.jsx';

// A card on the dashboard for anyone who hasn't connected the Telegram bot yet (full accounts only, and only if the bot
// is switched on). "Not now" hides it for a week, then it comes back. Connecting it removes it for good.
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
export default function TelegramNudge() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const key = `bt_tg_nudge:${user?.id}`;
  const [show, setShow] = useState(false);

  const follows = !!settings?.profile?.trackingStyle?.includes('tipster');
  useEffect(() => {
    if (!user || user.isGuest) return;
    try {
      const until = Number(localStorage.getItem(key));
      if (until && until > Date.now()) return;
      // Older versions stored "1" for good; treat that as a snooze that has run out so the card can return.
    } catch { /* storage blocked: still show it */ }
    let off = false;
    api.get('/telegram/status').then((d) => { if (!off && d?.enabled && !d.linked) setShow(true); }).catch(() => {});
    return () => { off = true; };
  }, [user, key]);

  if (!show) return null;
  const hide = () => { try { localStorage.setItem(key, String(Date.now() + SNOOZE_MS)); } catch { /* ignore */ } setShow(false); };
  return (
    <div className="guest-banner tg-nudge">
      <span className="gb-ic"><Icon name="send" size={18} /></span>
      <span className="gb-text">
        <strong>{follows ? 'Follow tipsters on Telegram?' : 'Get tips from Telegram?'}</strong>{' '}
        Forward a tip or a bet slip to the Betbooks bot and the bet is added for you.
      </span>
      <span className="tg-nudge-btns">
        <button type="button" className="btn-primary btn-sm" onClick={() => navigate('/account?open=telegram')}>Set it up</button>
        <button type="button" className="btn-ghost btn-sm" onClick={hide}>Not now</button>
      </span>
    </div>
  );
}
