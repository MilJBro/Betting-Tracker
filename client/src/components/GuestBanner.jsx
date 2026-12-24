import { useAuth } from '../context/AuthContext.jsx';
import { useAccountPrompt } from '../context/AccountPromptContext.jsx';
import Icon from './Icon.jsx';

// Shown to people using Betbooks as a guest, so keeping their bets is always one tap away (never a wall).
export default function GuestBanner() {
  const { user } = useAuth();
  const { askForAccount } = useAccountPrompt();
  if (!user?.isGuest) return null;
  return (
    <div className="guest-banner">
      <span className="gb-ic"><Icon name="lock" size={18} /></span>
      <span className="gb-text"><strong>You’re looking around as a guest.</strong> Create a free account to start tracking bets.</span>
      <button type="button" className="btn-primary btn-sm" onClick={() => askForAccount('saved')}>Create account</button>
    </div>
  );
}
