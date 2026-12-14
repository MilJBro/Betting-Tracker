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
import { shouldShowScanTip, recordScanTipShown, hideScanTipForever, recordScanUsed } from '../scanTip.js';

// A starter list so common sports (incl. horse racing) are always offered on
// the Add-bet form, even on a fresh account. Kept in sync with Bets.jsx.
const COMMON_SPORTS = [
  'Football', 'Horse Racing', 'Greyhounds', 'Tennis', 'Basketball', 'Cricket',
  'Golf', 'Boxing', 'MMA / UFC', 'Rugby', 'Darts', 'Snooker',
  'American Football', 'Baseball', 'Ice Hockey', 'Motorsport', 'Esports',
];

const AddBetContext = createContext(null);
export const useAddBet = () => useContext(AddBetContext);

// Renders the Add-bet slip as an app-level overlay so it opens over whichever
// tab you're on — no navigating to My bets and back. On save it invalidates the
// cached data so the tab you're on refreshes to include the new bet.
export function AddBetProvider({ children }) {
  const { settings, update: updateSettings } = useSettings();
  const { activeId, hasTracker } = useTracker();
  const toast = useToast();
  const navigate = useNavigate();
  const { ent, refresh: refreshPlan } = usePlan();
  const aiEnabled = ent?.ai?.enabled !== false; // show unless the server says it's off

  const [open, setOpen] = useState(false);
  const [bets, setBets] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [initialBet, setInitialBet] = useState(null);
  const [tip, setTip] = useState(false); // the "try scanning a slip" nudge
  const tipTimer = useRef(null);
  const scannedRef = useRef(false); // did the bet being entered come from a scan?
  const [formKey, setFormKey] = useState(0); // bump to remount the form with a new pre-fill
  const lastDateRef = useRef('');
  const scanInputRef = useRef(null);

  const openAddBet = () => {
    if (!hasTracker) { toast(NEED_TRACKER_MSG, 'info'); promptNewTracker(); return; }
    setInitialBet(null);
    scannedRef.current = false;
    setTip(false);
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

  // After a bet is typed in by hand, point out that a photo of the slip would have
  // filled it in. Skipped for people who already scan (or can't: scans off, or a
  // free account with none left, where it would only lead to the paywall).
  const maybeSuggestScan = () => {
    if (!aiEnabled) return;
    const q = ent?.scans;
    if (q && !q.unlimited && (q.used > 0 || q.remaining <= 0)) return;
    if (!shouldShowScanTip()) return;
    recordScanTipShown();
    clearTimeout(tipTimer.current);
    setTimeout(() => {
      setTip(true);
      tipTimer.current = setTimeout(() => setTip(false), 15000);
    }, 1000); // shortly after "Bet added"; the tip sits above that toast so they don't overlap
  };
  const dismissTip = (forever) => {
    clearTimeout(tipTimer.current);
    setTip(false);
    if (forever) hideScanTipForever();
  };
  const tryScanFromTip = () => {
    dismissTip(false);
    openAddBet();
    triggerScan(); // still inside the tap, so the photo picker is allowed to open
  };

  // Scan a bet-slip screenshot/photo into a pre-filled slip.
  const triggerScan = () => {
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
      recordScanUsed();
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

  async function save(form) {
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
    if (!scannedRef.current && !queued) maybeSuggestScan();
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
    <AddBetContext.Provider value={{ openAddBet, trackRunner, startBetWith, maybeSuggestScan }}>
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
          <span className="st-ic"><Icon name="camera" size={20} /></span>
          <div className="st-body">
            <strong>Skip the typing next time</strong>
            <span>Snap a photo or screenshot of your bet slip and Betbooks fills the bet in for you.</span>
            <div className="st-actions">
              <button type="button" className="btn-primary btn-sm" onClick={tryScanFromTip}>Try a scan</button>
              <button type="button" className="btn-ghost btn-sm" onClick={() => dismissTip(false)}>Not now</button>
              <button type="button" className="st-never" onClick={() => dismissTip(true)}>Don’t show again</button>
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
