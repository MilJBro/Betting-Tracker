import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import Icon from './Icon.jsx';

// For people who said they follow tipsters: tips can be sent to the Betbooks Telegram bot and tracked automatically.
// Shown on the dashboard until they connect it or close it. Only for full accounts, and only if the bot is switched on.
export default function TelegramNudge() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const key = `bt_tg_nudge:${user?.id}`;
  const [show, setShow] = useState(false);

  const follows = !!settings?.profile?.trackingStyle?.includes('tipster');
  useEffect(() => {
    if (!user || user.isGuest || !follows) return;
    try { if (localStorage.getItem(key)) return; } catch { /* storage blocked: still show it */ }
    let off = false;
    api.get('/telegram/status').then((d) => { if (!off && d?.enabled && !d.linked) setShow(true); }).catch(() => {});
    return () => { off = true; };
  }, [user, follows, key]);

  if (!show) return null;
  const hide = () => { try { localStorage.setItem(key, '1'); } catch { /* ignore */ } setShow(false); };
  return (
    <div className="guest-banner tg-nudge">
      <span className="gb-ic"><Icon name="send" size={18} /></span>
      <span className="gb-text"><strong>Follow tipsters on Telegram?</strong> Send their tips to the Betbooks bot and they’re tracked for you.</span>
      <span className="tg-nudge-btns">
        <button type="button" className="btn-primary btn-sm" onClick={() => navigate('/account?open=telegram')}>Set it up</button>
        <button type="button" className="btn-ghost btn-sm" onClick={hide}>Not now</button>
      </span>
    </div>
  );
}
