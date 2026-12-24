import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { invalidateData } from '../dataCache.js';
import PasswordInput from './PasswordInput.jsx';
import { keyboardFocus } from '../keyboardRoom.js';

// The sheet that turns a guest into a member. It keeps everything they've entered: it's the same account, now with
// an email and password. (Someone who already has an account can log in instead, which leaves the guest bets behind.)
const COPY = {
  track: ['Create an account to track this bet', 'It takes ten seconds. Your bet is saved the moment your account is made, and your answers come with you.'],
  saved: ['Create your free account', 'You need a free account to start tracking bets. They’re kept safe and you can log in from any device.'],
  scan: ['Create an account to scan slips', 'Scanning a slip uses our AI, so it needs a free account. It takes ten seconds and your bets come with you.'],
  pro: ['Create an account first', 'Pro is tied to your account. Create a free one now (your bets come with you), then pick a plan.'],
  generic: ['Create a free account', 'You need an account for this. It takes ten seconds and everything you’ve added comes with you.'],
  login: ['Log in', 'Log in to the account you already have. The bets you added as a guest won’t come with you.'],
};

export default function SaveProgressSheet({ reason = 'generic', after, onClose }) {
  const { upgrade, login } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState(reason === 'login' ? 'login' : 'create'); // create | login
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [title, body] = mode === 'login' ? COPY.login : (COPY[reason] || COPY.generic);

  async function submit(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      if (mode === 'login') { await login(email, password); }
      else {
        await upgrade(email, password);
        if (after) {
          // The account exists now: finish what they were doing (save the bet they had filled in).
          try { await after(); toast('Account created and bet added', 'success'); }
          catch (err) { toast(err?.message || 'Account created, but the bet didn’t save. Please add it again.', 'error'); }
        } else toast('Account created', 'success');
      }
      invalidateData();
      onClose();
    } catch (err) {
      setError(err.message || 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return createPortal(
    <div className="modal-overlay" style={{ zIndex: 95, ...(reason === 'saved' ? {} : { background: 'rgba(4, 8, 16, 0.96)' }) }} onMouseDown={() => !busy && onClose()}>
      <form className="modal sp-sheet" onMouseDown={(e) => e.stopPropagation()} onSubmit={submit} aria-label={title}>
        <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>{title}</h2>
        <p className="muted" style={{ margin: '0 0 16px', fontSize: 14, lineHeight: 1.5 }}>{body}</p>
        {error && <div className="error-banner">{error}</div>}
        <div className="field">
          <label>Email</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" onFocus={keyboardFocus} required />
        </div>
        <div className="field">
          <label>Password</label>
          <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === 'create' ? 'At least 8 characters' : 'Your password'} autoComplete={mode === 'create' ? 'new-password' : 'current-password'} required />
        </div>
        <button type="submit" className="btn-primary sp-go" disabled={busy}>{busy ? 'One moment…' : mode === 'create' ? 'Create free account' : 'Log in'}</button>
        {mode === 'create' && (
          <p className="muted sp-fine">By creating an account you confirm you’re 18 or over and agree to the <Link to="/terms" target="_blank">Terms</Link> and <Link to="/privacy" target="_blank">Privacy Policy</Link>.</p>
        )}
        <div className="sp-links">
          <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>Not now</button>
          <button type="button" className="st-never" onClick={() => { setMode(mode === 'create' ? 'login' : 'create'); setError(''); }}>
            {mode === 'create' ? 'I already have an account' : 'Create a new account instead'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
