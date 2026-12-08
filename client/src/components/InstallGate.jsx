import { useEffect, useState } from 'react';
import Logo from './Logo.jsx';
import { STEPS, installKey } from './InstallHowTo.jsx';
import { getInstallPrompt, clearInstallPrompt, onInstallChange } from '../pwa.js';
import { markAppReady } from '../boot.js';

// The step straight after sign-up on a phone: put Betbooks on the home screen
// before carrying on. A website can't add itself to the home screen (and iPhone
// gives it no button to do it), so this shows the steps, and on Android the real
// install button where the browser provides one. "Continue in browser" is always
// there: it's the one thing that stops this from costing us people.
export default function InstallGate({ onDone }) {
  const [prompt, setPrompt] = useState(getInstallPrompt());
  useEffect(() => onInstallChange(() => setPrompt(getInstallPrompt())), []);
  useEffect(() => { markAppReady(); }, []);
  const key = installKey();
  const steps = STEPS[key] || STEPS.generic;

  async function install() {
    if (!prompt) return;
    prompt.prompt();
    try { await prompt.userChoice; } catch { /* closed the prompt */ }
    clearInstallPrompt();
    setPrompt(null);
  }

  return (
    <div className="install-gate">
      <div className="ig-card">
        <div className="ig-logo"><Logo /></div>
        <img src="/icon-192.png" alt="" width="72" height="72" className="ig-icon" />
        <h1>You’re in. One more step</h1>
        <p className="ig-lead">Add Betbooks to your home screen. It opens like a real app, full screen, one tap away whenever you place a bet.</p>

        {prompt && <button type="button" className="btn-primary ig-main" onClick={install}>Add to home screen</button>}

        <ol className="howto-list ig-steps" data-browser={key}>
          {steps.map((step, i) => <li key={i}>{step}</li>)}
        </ol>

        <p className="ig-note">
          Then open Betbooks from its new icon and <strong>sign in with the same email and password</strong>. Your account is already set up.
        </p>

        <button type="button" className="ig-skip" onClick={onDone}>Continue in browser for now</button>
      </div>
    </div>
  );
}
