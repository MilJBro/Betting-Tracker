import { useEffect, useMemo, useRef, useState } from 'react';
import { isAccaType, multiTypeFor } from '../betTypes.js';
import { createPortal } from 'react-dom';
import { currencySymbol, money, formatOdds, parseOdds, unitSizeAt } from '../format.js';
import Icon from './Icon.jsx';
import { sportLayout } from '../sportLayout.js';
import { ewReturns } from '../settle.js';

// The result picker. Same words as My bets.
const STATUS_BOXES = [
  { key: 'pending', label: 'Open' },
  { key: 'won', label: 'Won' },
  { key: 'placed', label: 'Placed', ewOnly: true }, // each-way: placed but didn't win
  { key: 'lost', label: 'Lost' },
  { key: 'cashout', label: 'Cashed out' },
  { key: 'void', label: 'Void', voidOnly: true }, // only offered on a bet that is already void (settling as void is done from My bets)
];
// Each-way place-terms fractions (the place part pays at this fraction of odds).
const EW_FRACTIONS = ['1/5', '1/4', '1/3', '1/2', '1/6'];
// Common unit stakes offered as a quick-pick when the user stakes in units.
const UNIT_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 5, 10];

const blank = () => ({
  placed_at: new Date().toISOString().slice(0, 10),
  sport: '',
  event: '',
  selection: '',
  bet_type: '',
  bookmaker: '',
  tipster: '',
  stake: '',
  odds: '',
  status: 'pending',
  payout: '',
  tags: [],
  legs: [],
  each_way: false,
  ew_fraction: '1/5',
  ew_places: '',
  boost: 0, // winnings boost fraction (e.g. 0.25 = +25% on the profit)
});

// Winnings-boost options offered near the Return field (e.g. bet365's 25% / 50%
// bet builder boost). Stored as a fraction of the profit to add.
const BOOSTS = [
  { v: 0, label: 'No boost' },
  { v: 0.25, label: '+25%' },
  { v: 0.3, label: '+30%' },
  { v: 0.5, label: '+50%' },
];

// The usual boost choices, plus the current one when it's an odd size (e.g. a 10% boost carried over from an offer).
function boostOptions(current) {
  const c = Number(current) || 0;
  if (!c || BOOSTS.some((b) => b.v === c)) return BOOSTS;
  return [...BOOSTS, { v: c, label: `+${Math.round(c * 1000) / 10}%` }];
}

// Combined decimal odds for an accumulator = product of the legs' odds.
// Legs hold odds in the user's chosen format, so parse each to decimal first.
function combinedOdds(legs, fmt = 'decimal') {
  const valid = legs.filter((l) => parseOdds(l.odds, fmt) > 0);
  if (!valid.length) return 0;
  return valid.reduce((p, l) => p * parseOdds(l.odds, fmt), 1);
}

// An event is stored as "Home v Away". Split it back into the two sides for
// editing; join non-empty sides with " v " when saving.
function splitEvent(ev) {
  const parts = (ev || '').split(/\s+v(?:s\.?|ersus)?\s+/i);
  return { home: (parts[0] || '').trim(), away: (parts.length > 1 ? parts.slice(1).join(' v ') : '').trim() };
}

// A racing event is stored as "Course HH:MM" (e.g. "Ascot 15:30"). Split it
// back into its parts for editing; the time is any HH:MM / H.MM token.
function splitRace(ev) {
  const s = (ev || '').trim();
  const m = s.match(/\b(\d{1,2})[:.](\d{2})\b/);
  if (m) {
    const time = `${m[1].padStart(2, '0')}:${m[2]}`;
    const course = (s.slice(0, m.index) + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
    return { course, time };
  }
  return { course: s, time: '' };
}

// Fields the user can show/hide from the slip's own "Edit fields" panel. Stake
// and Status stay on (a bet needs them); Date and Sport are always shown too.
const EDITABLE_FIELDS = [
  { key: 'event', label: 'Event' },
  { key: 'selection', label: 'Selection' },
  { key: 'odds', label: 'Odds' },
  { key: 'bookmaker', label: 'Bookmaker' },
  { key: 'tipster', label: 'Tipster' },
  { key: 'payout', label: 'Return' },
  { key: 'tags', label: 'Tags' },
];

// The return the form works out for a bet: stake back plus profit (a winnings
// boost adds to the profit part only). Each-way depends on the outcome: won =
// Win + Place parts, placed = Place part, lost = nothing. `p` is the stake box
// (per part when each-way) and `d` the decimal odds. null when not computable,
// which includes a cash-out: only the person knows what they were paid.
function autoReturn({ d, p, status, eachWay, ewFraction, boost }) {
  if (!(d > 0 && p > 0) || status === 'cashout') return null;
  if (status === 'void') return Math.round(p * (eachWay ? 2 : 1) * 100) / 100; // stake back, no more
  if (eachWay) {
    const r = ewReturns(p, d, ewFraction, boost);
    return status === 'placed' ? r.place : status === 'lost' ? 0 : r.win;
  }
  return Math.round((p + (p * d - p) * (1 + (Number(boost) || 0))) * 100) / 100;
}

export default function BetForm({ initial, isEdit, onScan, scanQuota, fields, staking, currency, oddsFormat = 'decimal', defaults, tipsterFirst = false, bookmakers = [], sports = [], bets = [], defaultDate, onSetUnitSize, onToggleField, onSetDefault, onSave, onClose }) {
  // An existing bet is shown in the unit size it was placed under (the user may
  // have changed their unit size since); a new bet uses the current size.
  // Frozen for the life of the form when editing, so changing the unit size here
  // (which only applies from today) never re-interprets this bet's stake.
  // First time anyone opens Add a bet: point at the Scan button and say what it does.
  // Shown once per browser (remembered as soon as it appears), never when editing.
  const [scanIntro, setScanIntro] = useState(() => {
    if (isEdit || !onScan) return false;
    try { return !localStorage.getItem('bt_scan_intro'); } catch { return false; }
  });
  const scanBtnRef = useRef(null);
  const introRef = useRef(null);
  const [introArrow, setIntroArrow] = useState(null);
  useEffect(() => {
    if (!scanIntro) return;
    try { localStorage.setItem('bt_scan_intro', '1'); } catch { /* storage blocked */ }
    // Point the little arrow at the middle of the Scan button.
    const place = () => {
      const b = scanBtnRef.current?.getBoundingClientRect();
      const c = introRef.current?.getBoundingClientRect();
      if (b && c) setIntroArrow(Math.round(b.left + b.width / 2 - c.left));
    };
    place();
    const t = setTimeout(place, 300); // the sheet slides in; measure again once it settles
    return () => clearTimeout(t);
  }, [scanIntro]);

  const [betUnitSize] = useState(() => (isEdit && initial?.placed_at ? unitSizeAt(staking, initial.placed_at) : 0));
  const unitSize = isEdit && betUnitSize > 0 ? betUnitSize : Number(staking?.unitSize) || 0;
  const [editUnit, setEditUnit] = useState(false);
  const usesUnits = (staking?.mode === 'units' || staking?.mode === 'both') && unitSize > 0;
  const toUnits = (money) =>
    money === '' || money == null ? money : String(Math.round((money / unitSize) * 100) / 100);

  const [form, setForm] = useState(() => {
    const base = blank();
    // Pre-fill a brand-new bet (not an edit or a scan) with the user's defaults.
    if (!initial) {
      if (defaultDate) base.placed_at = defaultDate; // keep the last date when adding several
      if (defaults?.stake !== '' && defaults?.stake != null) base.stake = String(defaults.stake);
      if (defaults?.bookmaker) base.bookmaker = defaults.bookmaker;
      if (defaults?.sport) base.sport = defaults.sport; // only ever bets on one sport
    }
    const f = { ...base, ...(initial || {}) };
    if (initial) {
      // Show a saved bet's odds back in the user's chosen format for editing.
      f.odds = Number(initial.odds) > 0 ? formatOdds(initial.odds, oddsFormat) : '';
      f.each_way = !!initial.each_way;
      f.ew_fraction = initial.ew_fraction || '1/5';
      f.ew_places = initial.ew_places != null && initial.ew_places !== '' ? String(initial.ew_places) : '';
      f.boost = Number(initial.boost) || 0;
      // The stake box shows the per-part stake; each-way stores the doubled total.
      const totalMoney = Number(initial.stake) || 0;
      const perPartMoney = f.each_way ? totalMoney / 2 : totalMoney;
      if (usesUnits) {
        f.stake = initial.stake ? toUnits(perPartMoney) : '';
        f.payout = initial.payout != null && initial.payout !== '' ? toUnits(initial.payout) : f.payout;
      } else {
        f.stake = initial.stake ? String(Math.round(perPartMoney * 100) / 100) : '';
      }
    }
    return f;
  });

  // Single / accumulator / bet builder. Legs carry the selections; an acca also
  // keeps per-leg odds, a builder is priced as one combined figure.
  const initialLegs = Array.isArray(initial?.legs) ? initial.legs : [];
  const [kind, setKind] = useState(
    initial?.bet_type === 'Bet builder' ? 'builder'
    : initialLegs.length >= 2 || isAccaType(initial?.bet_type) ? 'acca'
    : 'single'
  );
  const [legs, setLegs] = useState(() =>
    initialLegs.length
      ? initialLegs.map((l) => ({ selection: l.selection || '', odds: Number(l.odds) > 0 ? formatOdds(l.odds, oddsFormat) : '' }))
      : [{ selection: '', odds: '' }, { selection: '', odds: '' }]
  );

  // Event is entered as two teams: "Home v Away".
  const [home, setHome] = useState(() => splitEvent(form.event).home);
  const [away, setAway] = useState(() => splitEvent(form.event).away);
  const composeEvent = () => [home.trim(), away.trim()].filter(Boolean).join(' v ');
  // Racing events split into a course and a time ("Ascot 15:30").
  const [course, setCourse] = useState(() => splitRace(form.event).course);
  const [raceTime, setRaceTime] = useState(() => splitRace(form.event).time);
  const composeRace = () => [course.trim(), raceTime.trim()].filter(Boolean).join(' ');
  // The slip layout follows the chosen sport.
  const layout = sportLayout(form.sport);
  const versus = layout === 'versus';
  // Each-way (Win + Place) applies to racing and other field sports (e.g. golf).
  const ewEligible = layout === 'racing' || layout === 'field';
  const eachWay = !!form.each_way && ewEligible;
  // A brand-new horse-racing bet starts as each-way (Win + Place), since that's
  // how most racing bets are placed, so the returns are worked out straight
  // away. Untick it for a win-only bet. Never touches an edited or scanned bet,
  // nor a choice the user has made themselves.
  const [ewTouched, setEwTouched] = useState(false);
  useEffect(() => {
    if (isEdit || initial || ewTouched) return;
    const want = layout === 'racing';
    setForm((f) => (!!f.each_way === want ? f : { ...f, each_way: want }));
  }, [layout]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sport is a dropdown; "Other…" reveals a free-text box for anything not
  // in the list. Match the saved sport to a list option case-insensitively.
  const sportOption = sports.find((s) => s.toLowerCase() === (form.sport || '').trim().toLowerCase()) || '';
  const [otherSport, setOtherSport] = useState(() => !!(form.sport || '').trim() && !sportOption);

  // Which preset unit the current stake matches, so the quick-pick shows the
  // chosen unit instead of snapping back to the placeholder. '' when custom.
  const stakeUnits = () => {
    if (form.stake === '' || form.stake == null || unitSize <= 0) return '';
    const u = usesUnits ? Number(form.stake) : Number(form.stake) / unitSize;
    const match = UNIT_STEPS.find((s) => Math.abs(s - u) < 1e-6);
    return match != null ? String(match) : '';
  };

  // The little note under the stake box, converting between units and money.
  const stakeHint = () => {
    const n = Number(form.stake);
    if (form.stake !== '' && n > 0) {
      return usesUnits
        ? `${n}u = ${money(n * unitSize, currency)}`
        : `${money(n, currency)} = ${Math.round((n / unitSize) * 100) / 100}u`;
    }
    return `1u = ${money(unitSize, currency)}`;
  };

  // The note under the payout box, showing the return in both money and units.
  const payoutHint = () => {
    const n = Number(form.payout);
    if (form.payout === '' || form.payout == null || !(n > 0) || unitSize <= 0) return '';
    return usesUnits
      ? `${n}u = ${money(n * unitSize, currency)}`
      : `${money(n, currency)} = ${Math.round((n / unitSize) * 100) / 100}u`;
  };

  // The note under the each-way controls: total outlay (both parts) and terms.
  const ewHint = () => {
    const p = Number(form.stake);
    if (!(p > 0)) return 'Stakes a Win part and a Place part — total outlay is 2× your stake.';
    const perPartMoney = usesUnits ? p * unitSize : p;
    return `Total outlay ${money(perPartMoney * 2, currency)} — ${money(perPartMoney, currency)} win + ${money(perPartMoney, currency)} place. Place pays at ${form.ew_fraction} of the odds.`;
  };

  // What the bet pays for each result, worked out as you type: wins (Win + Place
  // parts), places (Place part only) or loses. Shown for each-way bets once there
  // is a stake and odds. Amounts are in money, with units alongside when staking in units.
  const ewCard = () => {
    const p = Number(form.stake);
    const d = parseOdds(form.odds, oddsFormat);
    if (!(p > 0 && d > 1)) return null;
    const k = usesUnits ? unitSize : 1; // stake box -> money
    const r = ewReturns(p, d, form.ew_fraction, form.boost);
    const fmt = (v) => money(v * k, currency);
    const profit = (ret) => ret - r.outlay;
    const signed = (v) => (v >= 0 ? '+' : '−') + money(Math.abs(v) * k, currency);
    const rows = [
      { key: 'win', label: 'Wins', note: 'Win + Place parts', ret: r.win },
      { key: 'place', label: 'Places, doesn’t win', note: 'Place part only', ret: r.place },
      { key: 'lose', label: 'Loses', note: 'Nothing back', ret: r.lose },
    ];
    return (
      <div className="ew-card" aria-label="Each-way returns">
        <div className="ew-card-h">Each-way returns</div>
        {rows.map((x) => (
          <div className="ew-card-row" key={x.key}>
            <span className="ew-card-l">{x.label}<small>{x.note}</small></span>
            <span className="ew-card-v">
              {fmt(x.ret)}
              <small className={profit(x.ret) > 0 ? 'pos' : profit(x.ret) < 0 ? 'neg' : ''}>
                {profit(x.ret) > 0 ? `${signed(profit(x.ret))} profit` : profit(x.ret) < 0 ? `${signed(profit(x.ret))} loss` : 'break-even'}
              </small>
            </span>
          </div>
        ))}
      </div>
    );
  };

  const [tagInput, setTagInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [fieldsEditing, setFieldsEditing] = useState(false);

  // Once the user edits the payout themselves, stop auto-filling it. When
  // editing a saved bet, its return only counts as "typed by hand" if it differs
  // from what the form would have worked out (a cash-out, void or manual
  // amount) — otherwise changing the stake or odds must update the return too,
  // or the old figure would silently skew every total.
  const [payoutTouched, setPayoutTouched] = useState(() => {
    if (!(initial && initial.payout != null && initial.payout !== '')) return false;
    const d = kind === 'acca' ? combinedOdds(legs, oddsFormat) : parseOdds(form.odds, oddsFormat);
    const auto = autoReturn({
      d, p: Number(form.stake), status: form.status,
      eachWay: eachWay && kind === 'single', ewFraction: form.ew_fraction, boost: form.boost,
    });
    const saved = Number(form.payout);
    return auto == null || Math.abs(saved - auto) > Math.max(0.02, Math.abs(auto) * 0.01);
  });
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const statusOptions = STATUS_BOXES.filter((s) => form.status === s.key || (s.ewOnly ? eachWay : s.voidOnly ? initial?.status === 'void' : true));
  // A return typed in for a win isn't what a cash-out paid, nor the other way round, so crossing between them starts again.
  const setStatus = (s) => {
    if ((form.status === 'cashout') !== (s === 'cashout')) {
      setPayoutTouched(false);
      set('payout', '');
    }
    set('status', s);
  };

  const show = (k) => fields[k] !== false;
  // For people who follow tipsters this sits at the top of the form; otherwise it's further down.
  const tipsterField = show('tipster') && (
    <div className="field">
      <label>Tipster</label>
      <input value={form.tipster} onChange={(e) => set('tipster', e.target.value)} aria-label="Tipster" />
    </div>
  );
  const unitLabel = usesUnits ? ' (units)' : '';

  // The line at the foot of the slip: what comes back, and the profit or loss in it.
  const [returnOpen, setReturnOpen] = useState(false);
  const returnBox = form.status === 'cashout' || (show('payout') && (returnOpen || payoutTouched));
  const slipTotal = () => {
    const out = (Number(form.stake) || 0) * (eachWay && kind === 'single' ? 2 : 1);
    if (!(out > 0) || (form.status !== 'lost' && (form.payout === '' || form.payout == null))) return null;
    const back = form.status === 'lost' ? 0 : Number(form.payout) || 0;
    const fmt = (v, signed) => (usesUnits ? `${signed && v > 0 ? '+' : ''}${Math.round(v * 100) / 100}u` : money(v, currency, { signed }));
    return { label: { pending: 'Returns if it wins', lost: 'Returns', cashout: 'Cashed out for' }[form.status] || 'Returned', back: fmt(back), profit: fmt(back - out, true), up: back - out };
  };
  const total = slipTotal();

  const accaOdds = useMemo(() => combinedOdds(legs, oddsFormat), [legs, oddsFormat]);

  // Auto-fill the payout (return) as the user types, until they edit the payout
  // box themselves. Stake and payout share the same unit (money or units), so
  // odds is a plain multiplier. For an each-way bet the stake box holds the
  // per-part stake and the return depends on the outcome:
  //   won    → Win part (stake × odds) + Place part (stake × place odds)
  //   placed → Place part only            void/pending → the full-win figure
  useEffect(() => {
    if (payoutTouched) return;
    const d = kind === 'acca' ? accaOdds : parseOdds(form.odds, oddsFormat);
    const p = Number(form.stake); // per-part stake (or plain stake when not each-way)
    const ret = autoReturn({ d, p, status: form.status, eachWay: eachWay && kind === 'single', ewFraction: form.ew_fraction, boost: form.boost });
    const next = ret == null ? '' : String(ret);
    setForm((f) => (f.payout === next ? f : { ...f, payout: next }));
  }, [form.stake, form.odds, form.status, form.ew_fraction, form.boost, eachWay, kind, accaOdds, oddsFormat, payoutTouched]);

  const setLeg = (i, k, v) => setLegs((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const addLeg = () => setLegs((ls) => [...ls, { selection: '', odds: '' }]);
  const removeLeg = (i) => setLegs((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls));

  // What's missing before a bet can be saved (empty string = good to go), so a
  // half-filled form can't create a blank £0 bet. Messages name the field.
  function missingBit() {
    const stakeN = Number(form.stake);
    if (!(stakeN > 0)) return 'Enter your stake.';
    if (form.status === 'cashout' && (form.payout === '' || form.payout == null)) return 'Enter the amount you cashed out for.';
    if (kind === 'acca') {
      // A selection whose odds can't be read would quietly be left out of the price, so stop and say which one.
      const bad = legs.findIndex((l) => (l.selection || '').trim() && !(parseOdds(l.odds, oddsFormat) > 1));
      if (bad >= 0) return `Check the odds for selection ${bad + 1}.`;
      const priced = legs.filter((l) => (l.selection || '').trim() && parseOdds(l.odds, oddsFormat) > 1);
      if (priced.length < 2) return 'Add at least two selections, each with its odds.';
      return '';
    }
    if (kind === 'builder') {
      if (!legs.some((l) => (l.selection || '').trim())) return 'Add at least one selection.';
    } else {
      const event = layout === 'racing' ? composeRace() : versus ? composeEvent() : (form.event || '').trim();
      if (!(form.selection || '').trim() && !event) return 'Enter what you’re betting on.';
    }
    if (!(parseOdds(form.odds, oddsFormat) > 1)) return 'Enter the odds.';
    return '';
  }

  async function submit(e) {
    e.preventDefault();
    const missing = missingBit();
    if (missing) { setFormError(missing); return; }
    setFormError('');
    setSaving(true);
    try {
      const payload = { ...form };
      // Each-way stakes a Win and a Place part, so the total outlay is 2× the
      // per-part stake shown in the box. Payout already covers both parts.
      const isEW = eachWay && kind === 'single';
      const scale = usesUnits ? unitSize : 1;
      if (form.stake !== '' && form.stake != null) {
        payload.stake = Number(form.stake) * (isEW ? 2 : 1) * scale;
      }
      if (form.payout !== '' && form.payout != null) {
        payload.payout = Number(form.payout) * scale;
      }
      // In units the return box is rounded to 2 decimal places of a unit, which is worth pennies once converted back to money.
      // Unless the person typed the return themselves, work it out again from the exact money figures.
      if (usesUnits && !payoutTouched && form.payout !== '' && form.payout != null) {
        const dExact = kind === 'acca' ? accaOdds : parseOdds(form.odds, oddsFormat);
        const exact = autoReturn({ d: dExact, p: Number(form.stake) * scale, status: form.status, eachWay: isEW, ewFraction: form.ew_fraction, boost: form.boost });
        if (exact != null) payload.payout = exact;
      }
      payload.each_way = isEW;
      payload.ew_fraction = isEW ? form.ew_fraction : null;
      payload.ew_places = isEW && form.ew_places !== '' ? Number(form.ew_places) : null;
      payload.boost = Number(form.boost) || 0; // winnings boost applied to the return
      const eventFor = () =>
        layout === 'racing' ? composeRace()
        : versus ? composeEvent()
        : (form.event || '').trim();
      if (kind === 'acca') {
        const cleaned = legs
          .map((l) => ({ selection: l.selection.trim(), odds: parseOdds(l.odds, oddsFormat) }))
          .filter((l) => l.selection || l.odds > 0);
        const validOdds = cleaned.filter((l) => l.odds > 0);
        payload.legs = cleaned;
        payload.bet_type = multiTypeFor(Math.max(2, cleaned.length)); // Double, Treble or Accumulator by how many selections
        payload.odds = validOdds.length ? validOdds.reduce((p, l) => p * l.odds, 1) : '';
        payload.event = '';
        payload.selection = ''; // server builds a summary from the legs
      } else if (kind === 'builder') {
        // Multiple selections on one game, priced as a single combined figure.
        const cleaned = legs
          .map((l) => ({ selection: l.selection.trim(), odds: 0 }))
          .filter((l) => l.selection);
        payload.legs = cleaned;
        payload.bet_type = 'Bet builder';
        payload.odds = parseOdds(form.odds, oddsFormat);
        payload.event = eventFor();
        payload.selection = ''; // server builds a summary from the selections
      } else {
        payload.legs = [];
        payload.bet_type = 'Single';
        payload.odds = parseOdds(form.odds, oddsFormat);
        payload.event = eventFor();
      }
      await onSave(payload);
      onClose();
    } catch {
      // The parent has already shown the error; keep the sheet open to retry.
    } finally {
      setSaving(false);
    }
  }

  // Keep the sheet fitted to the VISIBLE viewport (above the on-screen
  // keyboard). iOS shrinks the visual viewport when the keyboard opens but not
  // the layout viewport, so a vh-sized fixed sheet would hide its bottom (the
  // Add button) behind the keyboard with no way to scroll to it. Sizing the
  // overlay to visualViewport.height makes the sheet's own scroll reveal it.
  const overlayRef = useRef(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const apply = () => {
      const el = overlayRef.current;
      if (!el) return;
      // Only shrink/offset the sheet when the on-screen keyboard is actually up
      // (the visible viewport is much shorter than the window). Otherwise clear
      // the inline sizing and let the CSS full-screen overlay govern — sizing to
      // visualViewport at open could otherwise wrongly place the sheet in the
      // top half on some devices.
      const keyboardOpen = window.innerHeight - vv.height > 120;
      if (keyboardOpen) {
        el.style.height = `${vv.height}px`;
        el.style.top = `${vv.offsetTop}px`;
      } else {
        el.style.height = '';
        el.style.top = '';
      }
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
    };
  }, []);

  // Bring the field you tap into view within the sheet once the keyboard is up.
  const onFieldFocus = (e) => {
    const t = e.target;
    if (!t.matches || !t.matches('input, select, textarea')) return;
    setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 120);
  };

  function addTag() {
    const t = tagInput.trim();
    if (t && !form.tags.includes(t)) set('tags', [...form.tags, t]);
    setTagInput('');
  }

  // Wipe the slip back to a fresh blank bet (keeping the user's defaults), for
  // when you've filled it out but need to start over.
  function clearForm() {
    const base = blank();
    if (defaultDate) base.placed_at = defaultDate;
    if (defaults?.stake !== '' && defaults?.stake != null) base.stake = String(defaults.stake);
    if (defaults?.bookmaker) base.bookmaker = defaults.bookmaker;
    if (defaults?.sport) base.sport = defaults.sport;
    setForm(base);
    setLegs([{ selection: '', odds: '' }, { selection: '', odds: '' }]);
    setKind('single');
    setHome(''); setAway(''); setCourse(''); setRaceTime('');
    setOtherSport(false);
    setTagInput('');
    setPayoutTouched(false);
    setReturnOpen(false);
  }

  return createPortal(
    <div className="modal-overlay" ref={overlayRef} onMouseDown={onClose}>
      <div className="modal slip" onMouseDown={(e) => e.stopPropagation()}>
        <div className="row spread" style={{ marginBottom: 12, flexWrap: 'nowrap', gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 20, whiteSpace: 'nowrap' }}>{isEdit ? 'Edit bet' : 'Add a bet'}</h2>
          <div className="row slip-tools" style={{ gap: 6, flexWrap: 'nowrap' }}>
            {!isEdit && onScan && (
              <button
                className="btn-ghost btn-sm scan-icon-btn"
                type="button"
                ref={scanBtnRef}
                onClick={() => { setScanIntro(false); onScan(); }}
                aria-label="Scan a bet slip"
                title="Scan a bet slip"
              >
                <span className="scan-btn-label">Scan</span>
                <Icon name="camera" size={17} />
              </button>
            )}
            {onToggleField && (
              <button
                className={fieldsEditing ? 'btn-accent btn-sm' : 'btn-ghost btn-sm'}
                type="button"
                onClick={() => setFieldsEditing((v) => !v)}
              >
                {fieldsEditing ? 'Done' : 'Edit fields'}
              </button>
            )}
            <button className="btn-ghost btn-sm sm-close-btn" type="button" onClick={onClose} aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
          </div>
        </div>

        {scanIntro && (
          <div className="scan-intro" ref={introRef} role="note" style={introArrow != null ? { '--arrow-x': `${introArrow}px` } : undefined}>
            <div className="si-text">
              <strong>Tip: scan a bet slip</strong>
              <span>Tap <b>Scan</b> and take a photo or screenshot of your slip. Betbooks reads it and fills the bet in for you.</span>
            </div>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setScanIntro(false)}>Got it</button>
          </div>
        )}

        {/* AI scan quota for free accounts (Pro is unlimited, so no line). */}
        {!isEdit && onScan && scanQuota && !scanQuota.unlimited && (
          <div className={`scan-quota${scanQuota.remaining <= 0 ? ' out' : ''}`}>
            {scanQuota.remaining > 0
              ? `${scanQuota.remaining} of ${scanQuota.limit} AI scans left this month`
              : 'No AI scans left this month — upgrade to Pro for unlimited'}
          </div>
        )}

        {/* Pro accounts: only mention the fair-use ceiling when it's getting close. */}
        {!isEdit && onScan && scanQuota?.unlimited && scanQuota.fairUse && scanQuota.fairUse.remaining <= Math.ceil(scanQuota.fairUse.limit * 0.1) && (
          <div className={`scan-quota${scanQuota.fairUse.remaining <= 0 ? ' out' : ''}`}>
            {scanQuota.fairUse.remaining > 0
              ? `${scanQuota.fairUse.remaining} scans left this month (fair use)`
              : `You've reached this month's fair-use limit of ${scanQuota.fairUse.limit} scans. It resets on the 1st.`}
          </div>
        )}

        {fieldsEditing && onToggleField && (
          <div className="field-editor">
            <div className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>
              Tap to choose what shows when adding a bet — saved for next time.
            </div>
            <div className="ftog-row">
              {EDITABLE_FIELDS.map(({ key, label }) => {
                const on = fields[key] !== false;
                return (
                  <button
                    key={key}
                    type="button"
                    className={on ? 'ftog on' : 'ftog'}
                    aria-pressed={on}
                    onClick={() => onToggleField(key, !on)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {!isEdit && onSetDefault && (
              <div className="field-defaults">
                <div className="muted" style={{ fontSize: 12.5, margin: '14px 0 8px' }}>
                  Pre-fill new bets with your usual values. Leave blank for none.
                </div>
                <div className="grid-2">
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>Default stake{usesUnits ? ' (units)' : ''}</label>
                    <input
                      type="number" min="0" step="0.01" inputMode="decimal"
                      value={defaults?.stake ?? ''}
                      placeholder={usesUnits ? '2' : '10.00'}
                      onChange={(e) => onSetDefault('stake', e.target.value)}
                    />
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>Default bookmaker</label>
                    <input value={defaults?.bookmaker ?? ''} placeholder="e.g. Bet365" onChange={(e) => onSetDefault('bookmaker', e.target.value)} />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <form onSubmit={submit} className="betform" onFocusCapture={onFieldFocus}>
          {/* Bet kind: single, a multiple (double / treble / accumulator, by how many selections) or a bet builder */}
          <div className="field">
            <div className="seg-group" role="group" aria-label="Bet type">
              <button type="button" className={kind === 'single' ? 'seg on' : 'seg'} onClick={() => setKind('single')}>Single</button>
              <button type="button" className={kind === 'acca' ? 'seg on' : 'seg'} onClick={() => setKind('acca')}>Multiple</button>
              <button type="button" className={kind === 'builder' ? 'seg on' : 'seg'} onClick={() => setKind('builder')}>Bet builder</button>
            </div>
          </div>

          <div className="grid-2 betgrid">
            {show('sport') && (
              <div className="field">
                <label>Sport</label>
                <select
                  value={otherSport ? '__other__' : sportOption}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '__other__') { setOtherSport(true); set('sport', ''); }
                    else { setOtherSport(false); set('sport', v); }
                  }}
                  aria-label="Sport or category"
                >
                  <option value="">Select a sport…</option>
                  {sports.map((s) => <option key={s} value={s}>{s}</option>)}
                  <option value="__other__">Other…</option>
                </select>
                {otherSport && (
                  <input
                    style={{ marginTop: 8 }}
                    value={form.sport}
                    onChange={(e) => set('sport', e.target.value)}
                    aria-label="Custom sport"
                    placeholder="Type a sport"
                    autoComplete="off"
                  />
                )}
              </div>
            )}
            <div className="field">
              <label>Date</label>
              <input type="date" value={form.placed_at} onChange={(e) => set('placed_at', e.target.value)} />
            </div>
          </div>

          {tipsterFirst && tipsterField}

          {/* Event — a single and a bet builder are both on one game */}
          {kind !== 'acca' && show('event') && (
            layout === 'racing' ? (
              <div className="grid-2 betgrid">
                <div className="field">
                  <label>Course / track</label>
                  <input value={course} onChange={(e) => setCourse(e.target.value)} aria-label="Course or track" autoComplete="off" />
                </div>
                <div className="field">
                  <label>Time <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></label>
                  <input type="time" value={raceTime} onChange={(e) => setRaceTime(e.target.value)} aria-label="Race time" />
                </div>
              </div>
            ) : versus ? (
              <div className="field">
                <label>{kind === 'builder' ? 'Game' : 'Event'}</label>
                <div className="team-vs">
                  <input value={home} onChange={(e) => setHome(e.target.value)} aria-label="Home team" placeholder="Home" autoComplete="off" />
                  <span className="vs">v</span>
                  <input value={away} onChange={(e) => setAway(e.target.value)} aria-label="Away team" placeholder="Away" autoComplete="off" />
                </div>
              </div>
            ) : (
              <div className="field">
                <label>{kind === 'builder' ? 'Game / event' : 'Event / tournament'} <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></label>
                <input value={form.event} onChange={(e) => set('event', e.target.value)} aria-label="Event or race" autoComplete="off" />
              </div>
            )
          )}

          {kind === 'single' && (
            <>
              <div className="grid-2 sel-odds">
                {show('selection') && (
                  <div className="field">
                    <label>{layout === 'racing' ? 'Horse / runner' : versus ? 'Selection' : 'Your selection'}</label>
                    <input value={form.selection} onChange={(e) => set('selection', e.target.value)} aria-label="Selection" autoComplete="off" />
                  </div>
                )}
                {show('odds') && (
                  <div className="field">
                    <label>Odds</label>
                    <input
                      type={oddsFormat === 'decimal' ? 'number' : 'text'}
                      {...(oddsFormat === 'decimal' ? { step: '0.01', min: '0' } : {})}
                      inputMode={oddsFormat === 'decimal' ? 'decimal' : 'text'}
                      value={form.odds}
                      onChange={(e) => set('odds', e.target.value)}
                      aria-label="Odds"
                      autoComplete="off"
                    />
                  </div>
                )}
              </div>
              {ewEligible && (
                <div className="field">
                  <div className="toggle-row" style={{ padding: '2px 0', borderBottom: 0 }}>
                    <span style={{ fontWeight: 600, fontSize: 14 }}>Each-way <span className="muted" style={{ fontWeight: 400 }}>(Win + Place)</span></span>
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={!!form.each_way}
                        onChange={(e) => { setEwTouched(true); setForm((f) => ({ ...f, each_way: e.target.checked, status: !e.target.checked && f.status === 'placed' ? 'pending' : f.status })); }}
                        aria-label="Each-way"
                      />
                      <span className="slider" />
                    </label>
                  </div>
                  {eachWay && (
                    <>
                      <div className="grid-2" style={{ marginTop: 10 }}>
                        <div className="field" style={{ margin: 0 }}>
                          <label>Place terms</label>
                          <select value={form.ew_fraction} onChange={(e) => set('ew_fraction', e.target.value)} aria-label="Place terms fraction">
                            {EW_FRACTIONS.map((fr) => <option key={fr} value={fr}>{fr} odds</option>)}
                          </select>
                        </div>
                        <div className="field" style={{ margin: 0 }}>
                          <label>Places <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></label>
                          <input type="number" min="1" step="1" value={form.ew_places} onChange={(e) => set('ew_places', e.target.value)} aria-label="Number of places" placeholder="e.g. 4" />
                        </div>
                      </div>
                      <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>{ewHint()}</div>
                      {ewCard()}
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {kind === 'builder' && (
            <>
              <div className="field">
                <label>Selections <span className="muted" style={{ fontWeight: 400 }}>(same game)</span></label>
                <div className="legs">
                  {legs.map((l, i) => (
                    <div className="leg-row builder-leg" key={i}>
                      <input
                        className="leg-sel"
                        value={l.selection}
                        onChange={(e) => setLeg(i, 'selection', e.target.value)}
                        aria-label={`Selection ${i + 1}`}
                        autoComplete="off"
                      />
                      <button
                        type="button" className="btn-ghost btn-sm leg-x"
                        onClick={() => removeLeg(i)} disabled={legs.length <= 1} title="Remove"
                      aria-label="Remove selection"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
                    </div>
                  ))}
                </div>
                <div className="row spread" style={{ marginTop: 6, alignItems: 'center', gap: 10 }}>
                  <button type="button" className="btn-ghost btn-sm" onClick={addLeg}>+ Add selection</button>
                  {show('odds') && (
                    <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                      <span className="muted" style={{ fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>Combined odds</span>
                      <input
                        type={oddsFormat === 'decimal' ? 'number' : 'text'}
                        {...(oddsFormat === 'decimal' ? { step: '0.01', min: '0' } : {})}
                        inputMode={oddsFormat === 'decimal' ? 'decimal' : 'text'}
                        value={form.odds}
                        onChange={(e) => set('odds', e.target.value)}
                        aria-label="Combined odds"
                        autoComplete="off"
                        style={{ width: 84 }}
                      />
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {kind === 'acca' && (
            <div className="field">
              <label>Selections</label>
              <div className="legs">
                {legs.map((l, i) => (
                  <div className="leg-row" key={i}>
                    <input
                      className="leg-sel"
                      value={l.selection}
                      onChange={(e) => setLeg(i, 'selection', e.target.value)}
                      aria-label={`Selection ${i + 1}`}
                      autoComplete="off"
                    />
                    <input
                      type={oddsFormat === 'decimal' ? 'number' : 'text'}
                      {...(oddsFormat === 'decimal' ? { step: '0.01', min: '0' } : {})}
                      inputMode={oddsFormat === 'decimal' ? 'decimal' : 'text'}
                      className="leg-odds"
                      value={l.odds}
                      onChange={(e) => setLeg(i, 'odds', e.target.value)}
                      aria-label={`Odds for selection ${i + 1}`}
                    />
                    <button
                      type="button" className="btn-ghost btn-sm leg-x"
                      onClick={() => removeLeg(i)} disabled={legs.length <= 1} title="Remove"
                      aria-label="Remove selection"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
                  </div>
                ))}
              </div>
              <div className="row spread" style={{ marginTop: 10 }}>
                <button type="button" className="btn-ghost btn-sm" onClick={addLeg}>+ Add selection</button>
                <div className="muted" style={{ fontSize: 13 }}>
                  Total odds <strong style={{ color: 'var(--text)', fontSize: 15 }}>{accaOdds ? formatOdds(accaOdds, oddsFormat) : '—'}</strong>
                </div>
              </div>
            </div>
          )}

          {show('stake') && (
              <div className="field">
                <label>Stake{unitLabel}{eachWay ? <span className="muted" style={{ fontWeight: 400 }}> · per part</span> : ''}</label>
                {unitSize > 0 ? (
                  <>
                    <div className="row" style={{ gap: 8 }}>
                      <input type="number" step="0.01" min="0" value={form.stake} onChange={(e) => set('stake', e.target.value)} aria-label={usesUnits ? 'Stake in units' : 'Stake'} style={{ flex: 1 }} />
                      <select
                        aria-label="Quick unit stake"
                        value={stakeUnits()}
                        onChange={(e) => {
                          if (!e.target.value) return;
                          const u = Number(e.target.value);
                          // In units mode the box holds units; in currency mode fill the money value.
                          set('stake', usesUnits ? String(u) : String(Math.round(u * unitSize * 100) / 100));
                        }}
                        style={{ flex: 'none', width: 96 }}
                      >
                        <option value="">Units</option>
                        {UNIT_STEPS.map((u) => <option key={u} value={u}>{u}u</option>)}
                      </select>
                    </div>
                    <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                      {stakeHint()}
                      {onSetUnitSize && (
                        <>
                          {' · '}
                          <button type="button" className="linklike" onClick={() => setEditUnit((v) => !v)}>
                            {editUnit ? 'Done' : 'Change unit size'}
                          </button>
                        </>
                      )}
                    </div>
                    {onSetUnitSize && editUnit && (
                      <div className="row" style={{ gap: 8, marginTop: 8, alignItems: 'center' }}>
                        <span className="muted" style={{ fontSize: 13 }}>1 unit =</span>
                        <span className="muted" style={{ fontWeight: 700 }}>{currencySymbol(currency)}</span>
                        <input
                          type="number" min="0.01" step="0.01" defaultValue={Number(staking?.unitSize) || ''}
                          aria-label="Set unit size"
                          onChange={(e) => {
                            const v = Number(e.target.value) || 0;
                            // Keep the selected preset unit and rescale the money,
                            // so "1u" stays 1u and the stake follows the new size.
                            const cur = stakeUnits();
                            if (v > 0 && !isEdit && cur !== '' && !usesUnits) set('stake', String(Math.round(Number(cur) * v * 100) / 100));
                            if (v > 0) onSetUnitSize(v); // a cleared box mid-typing is not a size
                          }}
                          style={{ width: 110 }}
                          autoFocus
                        />
                      </div>
                    )}
                    {onSetUnitSize && editUnit && isEdit && (
                      <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                        Applies to bets from today on. This bet stays at 1u = {money(unitSize, currency)}.
                      </div>
                    )}
                  </>
                ) : (
                  <input type="number" step="0.01" min="0" value={form.stake} onChange={(e) => set('stake', e.target.value)} aria-label="Stake" />
                )}
              </div>
            )}
          <div className="grid-2 betgrid">
            {show('bookmaker') && (
              <div className="field">
                <label>Bookmaker</label>
                <input
                  value={form.bookmaker}
                  onChange={(e) => set('bookmaker', e.target.value)}
                  aria-label="Bookmaker"
                  autoComplete="off"
                />
              </div>
            )}
            {show('payout') && (
              <div className="field">
                <label>Winnings boost</label>
                <select value={Number(form.boost) || 0} onChange={(e) => { set('boost', Number(e.target.value)); if (form.status !== 'cashout') setPayoutTouched(false); }} aria-label="Winnings boost">
                  {boostOptions(form.boost).map((b) => <option key={b.v} value={b.v}>{b.label}</option>)}
                </select>
              </div>
            )}
          </div>

          {!tipsterFirst && tipsterField}

          {show('status') && (
            <div className="field">
              <label>Result</label>
              <div className="seg-group slip-status" role="group" aria-label="Result">
                {statusOptions.map((s) => (
                  <button key={s.key} type="button" className={`seg st-${s.key}${form.status === s.key ? ' on' : ''}`} aria-pressed={form.status === s.key} onClick={() => setStatus(s.key)}>{s.label}</button>
                ))}
              </div>
            </div>
          )}
          {returnBox && (
            <div className="field">
              <label>{form.status === 'cashout' ? 'Cashed out for' : 'Return'}{unitLabel}</label>
              {usesUnits ? (
                <input
                  type="number" step="0.01" min="0" value={form.payout ?? ''}
                  onChange={(e) => { set('payout', e.target.value); setPayoutTouched(e.target.value !== ''); }}
                  aria-label="Payout or return"
                />
              ) : (
                <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                  <span className="muted" style={{ fontWeight: 700 }}>{currencySymbol(currency)}</span>
                  <input
                    type="number" step="0.01" min="0" value={form.payout ?? ''}
                    onChange={(e) => { set('payout', e.target.value); setPayoutTouched(e.target.value !== ''); }}
                    aria-label="Payout or return"
                    style={{ flex: 1 }}
                  />
                </div>
              )}
              {payoutHint() && (
                <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{payoutHint()}</div>
              )}
            </div>
          )}

          {show('tags') && (
            <div className="field">
              <label>Tags</label>
              <div className="row" style={{ marginBottom: 8 }}>
                <input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
                  aria-label="Add a tag"
                />
                <button type="button" className="btn-ghost btn-sm" onClick={addTag}>Add</button>
              </div>
              <div>
                {form.tags.map((t) => (
                  <span key={t} className="chip" style={{ cursor: 'pointer' }} onClick={() => set('tags', form.tags.filter((x) => x !== t))}>
                    {t} ✕
                  </span>
                ))}
              </div>
            </div>
          )}

          {formError && <div className="error-banner" role="alert" style={{ marginTop: 8 }}>{formError}</div>}
          <div className="slip-foot">
            <div className="slip-total" aria-live="polite">
              {total ? (
                <>
                  <span>{total.label}</span>
                  <b>{total.back}</b>
                  <span>
                    <i className={total.up > 0 ? 'pos' : total.up < 0 ? 'neg' : ''}>{total.profit}</i>
                    {show('payout') && !returnBox && form.status !== 'lost' && <button type="button" onClick={() => setReturnOpen(true)}>Change</button>}
                  </span>
                </>
              ) : <span>{form.status === 'cashout' ? 'Enter what you cashed out for' : 'Add a stake and odds to see the return'}</span>}
            </div>
            {!isEdit && <button type="button" className="slip-clear" onClick={clearForm}>Clear</button>}
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add bet'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
