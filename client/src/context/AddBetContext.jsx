import { createContext, useContext, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useSettings } from './SettingsContext.jsx';
import { useTracker } from './TrackerContext.jsx';
import { useToast } from './ToastContext.jsx';
import BetForm from '../components/BetForm.jsx';
import Spinner from '../components/Spinner.jsx';
import { usePlan } from '../usePlan.js';
import { scanBetSlip } from '../scan.js';
import { getCached, invalidateData } from '../dataCache.js';
import { queueBet } from '../offline.js';
import { isAccaType, multiTypeFor } from '../betTypes.js';
import { NEED_TRACKER_MSG, promptNewTracker } from '../needTracker.js';
import Icon from '../components/Icon.jsx';
import { recordManualBet, hideScanTipForever, recordScanUsed, noteScansLow, noteWin as noteWinMoment, noteTipster, markProShown } from '../scanTip.js';
import { useAuth } from './AuthContext.jsx';
import { money } from '../format.js';
import { useAccountPrompt } from './AccountPromptContext.jsx';

// A starter list so common sports (incl. horse racing) are always offered on
// the Add-bet form, even on a fresh account. Kept in sync with Bets.jsx.
const COMMON_SPORTS = [
  'Football', 'Horse Racing', 'Greyhounds', 'Tennis', 'Basketball', 'Cricket',
  'Golf', 'Boxing', 'MMA / UFC', 'Rugby', 'Darts', 'Snooker',
  'American Football', 'Baseball', 'Ice Hockey', 'Motorsport', 'Esports',
];

const AddBetContext = createContext(null);
export const useAddBet = () => useContext(AddBetContext);

const NUDGE_ICON = { scan: 'camera', scan_pro: 'camera', scans_low: 'camera', pro: 'zap', win: 'trophy', tipster: 'layers' };

// Renders the Add-bet slip as an app-level overlay so it opens over whichever
// tab you're on — no navigating to My bets and back. On save it invalidates the
// cached data so the tab you're on refreshes to include the new bet.
export function AddBetProvider({ children }) {
  const { settings, update: updateSettings } = useSettings();
  const { activeId, hasTracker } = useTracker();
  const toast = useToast();
  const navigate = useNavigate();
  const { ent, refresh: refreshPlan } = usePlan();
  const { user } = useAuth();
  const { askForAccount } = useAccountPrompt();
  const aiEnabled = ent?.ai?.enabled !== false; // show unless the server says it's off

  const [open, setOpen] = useState(false);
  const [bets, setBets] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [initialBet, setInitialBet] = useState(null);
  const [tip, setTip] = useState(null); // the nudge to show: null, or { kind: 'scan' | 'scan_pro' | 'pro' | 'scans_low' | 'win' | 'tipster', ... }
  const tipTimer = useRef(null);
  const tipDelay = useRef(null); // the short wait before a card appears (so it can be cancelled)
  const openRef = useRef(false); // is the Add-bet sheet open right now
  openRef.current = open;
  const scannedRef = useRef(false); // did the bet being entered come from a scan?
  const [formKey, setFormKey] = useState(0); // bump to remount the form with a new pre-fill
  const lastDateRef = useRef('');
  const scanInputRef = useRef(null);

  const openAddBet = () => {
    if (!hasTracker) { toast(NEED_TRACKER_MSG, 'info'); promptNewTracker(); return; }
    setInitialBet(null);
    scannedRef.current = false;
    clearTimeout(tipDelay.current); // a card still waiting to appear must not land on top of the next bet being typed
    setTip(null);
    // Seed autocomplete from cache instantly, then refresh from the server.
    setBets(getCached('bets:' + activeId)?.bets || []);
    if (activeId) api.get(`/bets?tracker=${activeId}`).then((d) => setBets(d.bets)).catch(() => {});
    setOpen(true);
  };
  const close = () => { setOpen(false); setInitialBet(null); };

  // Open the slip with a runner already filled in (from the racing page): course and time, horse, price and
  // the race's each-way terms. Stake is left for the person to enter, like a scanned bet.
  // Open the slip with a bookmaker and (for a boost) the boost already chosen, from the Offers page.
  const startBetWith = (fill) => {
    openAddBet();
    if (!hasTracker) return;
    setInitialBet({
      bet_type: '',
      bookmaker: fill.bookmaker || settings?.defaults?.bookmaker || '',
      boost: Number(fill.boost) > 0 ? Number(fill.boost) : 0,
    });
    setFormKey((k) => k + 1);
  };

  const trackRunner = (fill) => {
    openAddBet();
    if (!hasTracker) return;
    const bet = {
      sport: 'Horse Racing',
      event: fill.event || '',
      selection: fill.selection || '',
      odds: Number(fill.odds) > 0 ? Number(fill.odds) : '',
      bet_type: '',
      each_way: !!fill.each_way,
      ew_fraction: fill.ew_fraction || '',
      ew_places: fill.ew_places || '',
      bookmaker: settings?.defaults?.bookmaker || '',
      placed_at: fill.placed_at || '',
    };
    if (!bet.placed_at) delete bet.placed_at;
    setInitialBet(bet);
    setFormKey((k) => k + 1);
  };

  // A scanned bet was read: re-mount the slip pre-filled with the extracted
  // fields for the user to confirm. We keep the detected bet type (single /
  // bet builder / accumulator) accurate and build the legs so a bet builder
  // doesn't get flattened into a single.
  const applyParsed = (bet) => {
    const clean = { ...bet };
    // The tipster's stake/unit is their own and may differ from the user's, so
    // leave the stake (and the return derived from it) blank for the user to
    // fill — the Return recalculates from their stake, boost included.
    clean.stake = '';
    clean.payout = '';
    // Other names for a multiple (Fourfold, Acca...) become "Accumulator"; Double and Treble are types of their own.
    if (['Fourfold', 'Fivefold', 'Multiple', 'Acca'].includes(clean.bet_type)) {
      clean.bet_type = 'Accumulator';
    }
    const isMulti = isAccaType(clean.bet_type) || clean.bet_type === 'Bet builder';

    // Prefer the model's per-leg breakdown; otherwise recover legs from the
    // joined selection ("A / B / C") the scanner produces for multiples.
    let legs = Array.isArray(clean.legs)
      ? clean.legs
          .map((l) => ({ selection: (l.selection || '').trim(), odds: Number(l.odds) || 0 }))
          .filter((l) => l.selection)
      : [];
    if (isMulti && legs.length < 2 && typeof clean.selection === 'string' && clean.selection.includes(' / ')) {
      legs = clean.selection
        .split(' / ')
        .map((s) => ({ selection: s.trim(), odds: 0 }))
        .filter((l) => l.selection);
    }

    if (isMulti && legs.length >= 2) {
      // An accumulator is priced from its per-leg odds. If the slip only showed
      // the combined price, park it on the first leg so the product still
      // equals the shown odds and nothing is lost when saved.
      if (
        isAccaType(clean.bet_type) &&
        Number(clean.odds) > 1 &&
        !legs.some((l) => l.odds > 1)
      ) {
        legs = legs.map((l, i) => (i === 0 ? { ...l, odds: Number(clean.odds) } : l));
      }
      clean.legs = legs;
      if (isAccaType(clean.bet_type)) clean.bet_type = multiTypeFor(legs.length); // Double, Treble or Accumulator
    } else {
      // Not enough to build a multiple — fall back to a single so the odds and
      // selection stay put rather than opening an empty multi-leg form.
      delete clean.legs;
      if (isMulti) clean.bet_type = '';
    }

    scannedRef.current = true;
    setInitialBet(clean);
    setFormKey((k) => k + 1);
  };

  // Show one card once the "Bet added" toast (2.6s) has gone, so the two never overlap. Ignored cards close themselves.
  const showNudge = (n) => {
    clearTimeout(tipTimer.current);
    clearTimeout(tipDelay.current);
    tipDelay.current = setTimeout(() => {
      if (openRef.current) return; // someone is already adding the next bet: don't cover the form
      setTip(n);
      tipTimer.current = setTimeout(() => setTip(null), 15000);
    }, 2900);
  };

  // After a bet is saved, maybe point at something useful (see scanTip.js):
  //  · typed in by hand: counted, and on the 1st, 4th and 9th typed bet, scanning (and on the 9th, Pro)
  //  · scanned: if that leaves a free account with 1 or 0 scans for the month, Pro
  //  · either way, a bet that names a tipster can offer a separate tracker for them (Pro)
  const afterBetAdded = (form, { scanned = false } = {}) => {
    if (!user) return;
    if (user.isGuest) return; // guests can't save bets (see save), so there's nothing to nudge
    const free = !ent?.pro;
    let nudge = null;
    if (scanned) {
      const q = ent?.scans;
      if (free && q && !q.unlimited) nudge = noteScansLow(user.id, { remaining: q.remaining, month: new Date().toISOString().slice(0, 7) });
    } else {
      const q = ent?.scans;
      const canScan = aiEnabled && !(q && !q.unlimited && (q.used > 0 || q.remaining <= 0));
      const r = recordManualBet(user.id, { pro: !!ent?.pro, canScan });
      if (r.nudge) {
        nudge = { kind: r.nudge, stage: r.stage };
        if (r.nudge === 'scan_pro' || r.nudge === 'pro') markProShown(user.id);
      }
    }
    if (!nudge && free && form?.tipster) nudge = noteTipster(user.id, { tipster: form.tipster });
    if (nudge) showNudge(nudge);
  };

  // A bet was just marked won: if that takes a free account's profit over a new milestone, say well done and mention Pro.
  const noteWin = async () => {
    if (!user || ent?.pro || !activeId) return;
    try {
      const d = await api.get(`/bets/stats?tracker=${activeId}`);
      const n = noteWinMoment(user.id, { netProfit: Number(d?.stats?.netProfit) || 0 });
      if (n) showNudge({ ...n, text: money(n.netProfit, settings?.currency || 'GBP') });
    } catch { /* no network: no prompt */ }
  };
  const dismissTip = (forever) => {
    clearTimeout(tipTimer.current);
    setTip(null);
    if (forever) hideScanTipForever(user?.id);
  };
  const seeProFromTip = () => { dismissTip(false); navigate('/pricing'); };
  const tryScanFromTip = () => {
    dismissTip(false);
    openAddBet();
    triggerScan(); // still inside the tap, so the photo picker is allowed to open
  };

  // Scan a bet-slip screenshot/photo into a pre-filled slip.
  const triggerScan = () => {
    if (user?.isGuest) { askForAccount('scan'); return; } // scanning uses our AI, so it needs an account
    // Wake the (possibly idle) server while the user is picking a photo, so the
    // scan request doesn't hit a cold start and time out.
    fetch('/api/health').catch(() => {});
    scanInputRef.current?.click();
  };
  async function onScanFile(e) {
    // Several screenshots may be picked for one long slip — they're merged.
    const files = Array.from(e.target.files || []);
    e.target.value = ''; // allow picking the same file(s) again later
    if (!files.length) return;
    setScanning(true);
    try {
      let res;
      try {
        res = await scanBetSlip(files);
      } catch (err) {
        // Transient failure — a connection drop, a timeout, or the server
        // waking up / briefly overloaded (502/503/504). Try once more before
        // surfacing an error (the quota only counts a successful scan).
        const transient = err?.timeout || !err?.status || [502, 503, 504].includes(err?.status);
        if (transient) {
          await new Promise((r) => setTimeout(r, 1500));
          res = await scanBetSlip(files);
        } else {
          throw err;
        }
      }
      applyParsed(res.bet);
      recordScanUsed(user?.id);
      toast('Scan A Bet', 'success');
      refreshPlan(); // update the remaining-scans counter
    } catch (err) {
      if (err?.data?.upgrade || err?.status === 402) {
        close(); navigate('/pricing');
        toast(err.message || 'You’ve used all your free scans this month. Head to Plans to go unlimited.', 'error');
        refreshPlan(); // refresh usage so the counter shows 0 left
      } else if (err?.timeout) {
        toast('That took too long — give it another go.', 'error');
      } else if (!err?.status || /load failed|failed to fetch|network/i.test(err?.message || '')) {
        // No HTTP response at all — a connection issue (or the server waking up).
        toast('Couldn’t reach the server — check your connection and try again.', 'error');
      } else {
        toast(err?.message || 'Couldn’t read that bet — try a clearer screenshot.', 'error');
      }
    } finally {
      setScanning(false);
    }
  }

  // Saving the bet. A guest can fill the form in but not save: they're asked to create an account, and the bet is saved
  // the moment it exists (the form stays open behind the sheet if they back out).
  async function save(form) {
    if (user?.isGuest) {
      const scanned = scannedRef.current;
      askForAccount('track', { after: async () => { await commitBet(form, scanned); close(); } });
      throw new Error('needs an account'); // keeps the form open; the sheet is the message
    }
    return commitBet(form, scannedRef.current);
  }

  async function commitBet(form, scanned) {
    let queued = false;
    try {
      await api.post('/bets', { ...form, tracker_id: activeId });
    } catch (e) {
      if (e?.network) {
        // No signal: keep the bet on this device and send it when we're back online.
        queueBet({ ...form, tracker_id: activeId });
        queued = true;
      } else {
        toast(e.message, 'error');
        throw e; // keep the form open so the user can retry
      }
    }
    toast(queued ? 'Saved on this phone — it’ll be added when you’re back online' : 'Bet added', 'success');
    if (form.placed_at) lastDateRef.current = form.placed_at; // next new bet keeps this date
    if (!queued) invalidateData(); // refresh whatever tab is on screen
    if (!queued) afterBetAdded(form, { scanned });
    scannedRef.current = false;
  }

  const bookmakers = useMemo(
    () => [...new Set(bets.map((b) => b.bookmaker).filter(Boolean))].sort(),
    [bets]
  );
  // Sports you've used, seeded with the common list + your onboarding picks.
  const sportSuggestions = useMemo(() => {
    const picked = Array.isArray(settings?.profile?.sports) ? settings.profile.sports : [];
    const seed = [...COMMON_SPORTS, ...picked];
    const seen = new Set();
    const out = [];
    [...seed, ...bets.map((b) => b.sport)].forEach((s) => {
      const v = (s || '').trim();
      if (!v) return;
      const k = v.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push(v);
    });
    return out;
  }, [settings, bets]);

  return (
    <AddBetContext.Provider value={{ openAddBet, trackRunner, startBetWith, afterBetAdded, noteWin }}>
      {children}
      {open && settings && (
        <BetForm
          key={formKey}
          initial={initialBet}
          isEdit={false}
          onScan={aiEnabled ? triggerScan : undefined}
          scanQuota={ent?.scans}
          fields={settings.fields || {}}
          staking={settings.staking}
          currency={settings.currency}
          oddsFormat={settings.oddsFormat || 'decimal'}
          defaults={settings.defaults}
          tipsterFirst={!!settings.profile?.trackingStyle?.includes('tipster')}
          bookmakers={bookmakers}
          sports={sportSuggestions}
          bets={bets}
          defaultDate={lastDateRef.current}
          onSetUnitSize={(v) => updateSettings({ staking: { ...settings.staking, unitSize: v } })}
          onToggleField={(k, v) => updateSettings({ fields: { ...settings.fields, [k]: v } })}
          onSetDefault={(k, v) => updateSettings({ defaults: { ...settings.defaults, [k]: v } })}
          onSave={save}
          onClose={close}
        />
      )}
      {/* Hidden picker for "Scan a photo" — no `capture` so iOS offers Photo
          Library (for saved tipster screenshots) as well as the camera.
          `multiple` lets a long slip be captured across several screenshots. */}
      <input ref={scanInputRef} type="file" accept="image/*" multiple onChange={onScanFile} hidden />
      {tip && createPortal(
        <div className="scan-tip" role="status">
          <span className="st-ic"><Icon name={NUDGE_ICON[tip.kind] || 'camera'} size={20} /></span>
          <div className="st-body">
            {tip.kind === 'scan' && (
              <>
                <strong>{tip.stage === 0 ? 'Skip the typing next time' : 'Tired of typing bets in?'}</strong>
                <span>{tip.stage === 0
                  ? 'Snap a photo or screenshot of your bet slip and Betbooks fills the bet in for you.'
                  : 'Scan the slip instead. Betbooks reads it and fills everything in, in a couple of seconds.'}</span>
              </>
            )}
            {tip.kind === 'scan_pro' && (
              <>
                <strong>Scan every bet in seconds</strong>
                <span>Free accounts get {ent?.scans?.remaining ?? 5} scans a month. Pro gives you unlimited scans, full stats and more.</span>
              </>
            )}
            {tip.kind === 'pro' && (
              <>
                <strong>Get more from Betbooks</strong>
                <span>Pro adds unlimited bet scans, full stats and breakdowns, and more than one tracker.</span>
              </>
            )}
            {tip.kind === 'scans_low' && (
              <>
                <strong>{tip.remaining === 0 ? 'That was your last free scan this month' : '1 free scan left this month'}</strong>
                <span>{tip.remaining === 0
                  ? 'Your free scans come back next month. With Pro you can scan as many slips as you like.'
                  : 'With Pro you can scan as many slips as you like, so you never have to type a bet in.'}</span>
              </>
            )}
            {tip.kind === 'win' && (
              <>
                <strong>You’re up {tip.text} overall</strong>
                <span>Nice run. Pro shows which sports, bookmakers and tipsters it’s coming from, so you can do more of what works.</span>
              </>
            )}
            {tip.kind === 'tipster' && (
              <>
                <strong>Following {tip.tipster}?</strong>
                <span>With Pro you can keep a separate tracker for each tipster, so every record stays clean and you can see who’s really paying.</span>
              </>
            )}
            <div className="st-actions">
              {(tip.kind === 'scan' || tip.kind === 'scan_pro') && <button type="button" className="btn-primary btn-sm" onClick={tryScanFromTip}>Try a scan</button>}
              {tip.kind !== 'scan' && (
                <button type="button" className={(tip.kind === 'scan_pro' ? 'btn-ghost' : 'btn-primary') + ' btn-sm'} onClick={seeProFromTip}>
                  {ent?.billing?.trialDays > 0 ? `Try Pro free for ${ent.billing.trialDays} days` : 'See Pro'}
                </button>
              )}
              <button type="button" className="btn-ghost btn-sm" onClick={() => dismissTip(false)}>Not now</button>
              {(tip.kind === 'scan' || tip.kind === 'scan_pro') && <button type="button" className="st-never" onClick={() => dismissTip(true)}>Don’t show again</button>}
            </div>
          </div>
        </div>,
        document.body
      )}
      {scanning && createPortal(
        <div className="modal-overlay" style={{ alignItems: 'center' }}>
          <div className="scan-loading"><Spinner /><span>Reading your bet slip…</span></div>
        </div>,
        document.body
      )}
    </AddBetContext.Provider>
  );
}
