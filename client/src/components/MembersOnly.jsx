import { useState } from 'react';
import { Link } from 'react-router-dom';
import AuthPanel from './AuthPanel.jsx';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useAccountPrompt } from '../context/AccountPromptContext.jsx';
import { useSeo } from '../useSeo.js';

// What someone sees instead of a members-only page (calculators, offers) when they haven't made an account yet.
// Logged-out visitors get the sign-up form right here; guests (people looking around) get the "create your account" sheet.
// `what` is the plain name of the page, e.g. "calculators".
export default function MembersOnly({ what, blurb, icon = 'lock' }) {
  const { user } = useAuth();
  const { askForAccount } = useAccountPrompt();
  const [mode, setMode] = useState('register');
  useSeo('Betbooks', 'Betbooks is a betting tracker. Log your bets and see your real profit, ROI and win rate.');

  const card = (
    <div className="card members-only">
      <span className="members-only-ic"><Icon name={icon} size={26} /></span>
      <h1>The {what} are for members</h1>
      <p className="muted">{blurb} Create a free account to use them. It takes ten seconds.</p>
      {user?.isGuest && (
        <button type="button" className="btn-primary" style={{ width: '100%' }} onClick={() => askForAccount('generic')}>Create a free account</button>
      )}
    </div>
  );

  if (user) return <div className="main">{card}</div>; // a guest, inside the app

  return (
    <div className="legal-wrap">
      <div className="legal calc-page">
        <div className="row spread" style={{ marginBottom: 20 }}>
          <Link to="/" className="brand" style={{ fontSize: 20, textDecoration: 'none', color: 'var(--text)' }}><Logo /></Link>
          <Link to="/" className="btn-ghost btn-sm">← Back</Link>
        </div>
        {card}
        <div style={{ marginTop: 18 }}><AuthPanel mode={mode} onMode={setMode} /></div>
        <p className="muted" style={{ textAlign: 'center', fontSize: 12, marginTop: 18 }}>
          Please gamble responsibly ·{' '}
          <a href="https://www.begambleaware.org/" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>BeGambleAware</a>
        </p>
      </div>
    </div>
  );
}
