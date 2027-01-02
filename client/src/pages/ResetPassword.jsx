import { useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { api } from '../api.js';
import Logo from '../components/Logo.jsx';
import PasswordInput from '../components/PasswordInput.jsx';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (password !== confirm) return setError('Those two passwords don’t match');
    setBusy(true);
    try {
      await api.post('/auth/reset-password', { token, newPassword: password });
      setDone(true);
      setTimeout(() => navigate('/'), 1800);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand"><Logo /></div>
        <div className="card auth-panel">
          <h1>{token ? 'Choose a new password' : 'This link doesn’t work'}</h1>
          {!token ? (
            <p className="muted">Part of the reset link is missing. Go to log in, tap “Forgot your password?” and we’ll email you a new one.</p>
          ) : done ? (
            <div className="success-banner">Password updated. Taking you to log in…</div>
          ) : (
            <form onSubmit={submit}>
              {error && <div className="error-banner">{error}</div>}
              <div className="field">
                <label>New password</label>
                <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" ariaLabel="New password" required />
              </div>
              <div className="field">
                <label>Type it again</label>
                <PasswordInput value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" ariaLabel="Confirm new password" required />
              </div>
              <button type="submit" className="btn-primary" style={{ width: '100%' }} disabled={busy}>
                {busy ? 'Updating…' : 'Update password'}
              </button>
            </form>
          )}
          <p className="auth-alt"><Link to="/">Back to log in</Link></p>
        </div>
      </div>
    </div>
  );
}
