import { useEffect, useState } from 'react';
import { FEATURES } from '../features.js';
import { api } from '../api.js';
import { useSettings } from '../context/SettingsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Toggle from './Toggle.jsx';

// Your public page and the community listing: what is shown, the link, and
// whether you appear in the Community directory. Lives in You → Sharing.
export default function SharingSettings() {
  const { settings, update } = useSettings();
  const toast = useToast();
  const [share, setShare] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { api.get('/share/me').then((d) => setShare(d.share)).catch(() => {}); }, []);
  if (!settings) return null;
  const sharing = settings.sharing;
  const set = (k, v) => update({ sharing: { ...sharing, [k]: v } });

  async function enable() {
    try { const d = await api.post('/share/enable'); setShare(d.share); toast('Share link created', 'success'); }
    catch (e) { toast(e.message, 'error'); }
  }
  async function disable() {
    try { await api.post('/share/disable'); setShare((s) => ({ ...s, enabled: false, listed: false })); toast('Sharing turned off'); }
    catch (e) { toast(e.message, 'error'); }
  }
  async function setListed(v) {
    try {
      const d = await api.post('/share/listing', { listed: v });
      setShare((s) => ({ ...s, listed: d.listed }));
      toast(d.listed ? 'You’re listed in the community' : 'Removed from the community list');
    } catch (e) { toast(e.message, 'error'); }
  }
  const url = share?.publicId ? `${window.location.origin}/share/${share.publicId}` : '';
  function copy() {
    navigator.clipboard?.writeText(url);
    setCopied(true);
    toast('Link copied', 'success');
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Publish a read-only page of how you’re getting on. You choose what it shows.</p>

      <div className="field">
        <label>Display name on your public page</label>
        <input value={sharing.displayName} placeholder="Defaults to your username" onChange={(e) => set('displayName', e.target.value)} />
      </div>

      <Toggle label="Show net profit" checked={sharing.showProfit} onChange={(v) => set('showProfit', v)} />
      <Toggle label="Show ROI" checked={sharing.showRoi} onChange={(v) => set('showRoi', v)} />
      <Toggle label="Show win rate" checked={sharing.showWinRate} onChange={(v) => set('showWinRate', v)} />
      <Toggle label="Show stake amounts" description="Off by default to keep your money private" checked={sharing.showStakes} onChange={(v) => set('showStakes', v)} />
      <Toggle label="Show recent bets" checked={sharing.showRecentBets} onChange={(v) => set('showRecentBets', v)} />

      <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
        {share?.enabled ? (
          <>
            <label>Your public link</label>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <input readOnly value={url} style={{ flex: 1, minWidth: 200 }} onFocus={(e) => e.target.select()} />
              <button type="button" className="btn-primary btn-sm" onClick={copy}>{copied ? 'Copied!' : 'Copy'}</button>
              <a className="btn-ghost btn-sm" href={url} target="_blank" rel="noreferrer" style={{ display: 'inline-block' }}>Open</a>
              <button type="button" className="btn-danger btn-sm" onClick={disable}>Stop sharing</button>
            </div>
            {FEATURES.community && <div style={{ marginTop: 14 }}>
              <Toggle
                label="List me in the community"
                description="Appear in the Community directory so other users can find and follow you. Followers see your recent bets if “Show recent bets” is on."
                checked={!!share.listed}
                onChange={setListed}
              />
            </div>}
          </>
        ) : (
          <button type="button" className="btn-primary" onClick={enable}>Create a share link</button>
        )}
      </div>
    </>
  );
}
