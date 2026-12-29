import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.js';
import { getCached, setCached } from '../dataCache.js';
import { useSettings } from '../context/SettingsContext.jsx';
import { useTracker } from '../context/TrackerContext.jsx';
import { useAddBet } from '../context/AddBetContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { money } from '../format.js';
import Icon from '../components/Icon.jsx';
import Spinner from '../components/Spinner.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import MembersOnly from '../components/MembersOnly.jsx';
import { useAuth } from '../context/AuthContext.jsx';

// Free bets and boosts you've been given, so none run out unused.

const KINDS = [
  { key: 'free_bet', label: 'Free bet', icon: 'gift' },
  { key: 'boost', label: 'Boost', icon: 'zap' },
  { key: 'other', label: 'Other', icon: 'ticket' },
];

const dateStr = (d) => d.toLocaleDateString('en-CA'); // YYYY-MM-DD in the phone's own time zone
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return dateStr(d); };
const niceDate = (ymd) => new Date(ymd + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function titleOf(o, currency) {
  if (o.kind === 'free_bet') return `${money(o.amount || 0, currency)} free bet`;
  if (o.kind === 'boost') return `${Number(o.boostPct)}% winnings boost`;
  return o.note || o.bookmaker || 'Offer';
}

// How long is left, as words and a colour.
function expiry(o) {
  if (o.status === 'used') return { text: o.usedAt ? `Used ${niceDate(o.usedAt.slice(0, 10))}` : 'Used', tone: 'muted' };
  if (o.daysLeft == null) return { text: 'No expiry', tone: 'muted' };
  if (o.daysLeft < 0) return { text: 'Expired', tone: 'bad' };
  if (o.daysLeft === 0) return { text: 'Expires today', tone: 'bad' };
  if (o.daysLeft === 1) return { text: 'Expires tomorrow', tone: 'warn' };
  if (o.daysLeft <= 3) return { text: `${o.daysLeft} days left`, tone: 'warn' };
  return { text: `Expires ${niceDate(o.expiresOn)}`, tone: 'muted' };
}

const byUrgency = (a, b) => {
  if (a.daysLeft == null && b.daysLeft == null) return 0;
  if (a.daysLeft == null) return 1;
  if (b.daysLeft == null) return -1;
  return a.daysLeft - b.daysLeft;
};

// ---------------------------------------------------------------- add / edit sheet
function OfferSheet({ offer, bookmakers, onClose, onSaved, onDeleted }) {
  const toast = useToast();
  const editing = !!offer;
  const [kind, setKind] = useState(offer?.kind || 'free_bet');
  const [bookmaker, setBookmaker] = useState(offer?.bookmaker || '');
  const [amount, setAmount] = useState(offer?.amount != null ? String(offer.amount) : '');
  const [boost, setBoost] = useState(offer?.boostPct != null ? String(offer.boostPct) : '');
  const [note, setNote] = useState(offer?.note || '');
  const [expiresOn, setExpiresOn] = useState(offer?.expiresOn || '');
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  const save = async (e) => {
    e?.preventDefault();
    setBusy(true);
    const body = {
      kind, bookmaker, note, expiresOn: expiresOn || null,
      amount: kind === 'free_bet' ? amount : undefined,
      boostPct: kind === 'boost' ? boost : undefined,
    };
    try {
      const r = editing ? await api.put('/offers/' + offer.id, body) : await api.post('/offers', body);
      onSaved(r.offer, editing);
    } catch (err) {
      toast(err.message || 'Couldn’t save that.', 'error');
      setBusy(false);
    }
  };
  const toggleUsed = async () => {
    setBusy(true);
    try {
      const r = await api.put('/offers/' + offer.id, { status: offer.status === 'used' ? 'active' : 'used' });
      onSaved(r.offer, true);
    } catch (err) { toast(err.message || 'Couldn’t update that.', 'error'); setBusy(false); }
  };
  const del = async () => {
    setBusy(true);
    try { await api.del('/offers/' + offer.id); onDeleted(offer.id); }
    catch (err) { toast(err.message || 'Couldn’t delete that.', 'error'); setBusy(false); setConfirmDel(false); }
  };

  return createPortal(
    <div className="modal-overlay" onMouseDown={() => !busy && onClose()}>
      <form className="modal of-sheet" onMouseDown={(e) => e.stopPropagation()} onSubmit={save} aria-label={editing ? 'Edit offer' : 'Add an offer'}>
        <div className="row spread" style={{ marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 20 }}>{editing ? 'Edit offer' : 'Add an offer'}</h2>
          <button type="button" className="sm-close" onClick={onClose} aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </div>

        <div className="seg-group" role="tablist" style={{ marginBottom: 14 }}>
          {KINDS.map((k) => (
            <button key={k.key} type="button" className={'seg' + (kind === k.key ? ' on' : '')} onClick={() => setKind(k.key)}>{k.label}</button>
          ))}
        </div>

        <div className="field">
          <label>Bookmaker</label>
          <input list="of-books" value={bookmaker} onChange={(e) => setBookmaker(e.target.value)} placeholder="e.g. Bet365" autoCapitalize="words" />
          <datalist id="of-books">{bookmakers.map((b) => <option key={b} value={b} />)}</datalist>
        </div>

        {kind === 'free_bet' && (
          <div className="field">
            <label>Free bet value</label>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="10" />
          </div>
        )}
        {kind === 'boost' && (
          <div className="field">
            <label>Boost (%)</label>
            <input inputMode="decimal" value={boost} onChange={(e) => setBoost(e.target.value)} placeholder="25" />
          </div>
        )}
        {kind === 'other' && (
          <div className="field">
            <label>What is it?</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Money back if it loses" maxLength={200} />
          </div>
        )}

        <div className="field">
          <label>Runs out</label>
          <input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
          <div className="of-chips">
            {[['Today', 0], ['Tomorrow', 1], ['In a week', 7]].map(([l, n]) => (
              <button key={l} type="button" className={expiresOn === inDays(n) ? 'on' : ''} onClick={() => setExpiresOn(inDays(n))}>{l}</button>
            ))}
            <button type="button" className={!expiresOn ? 'on' : ''} onClick={() => setExpiresOn('')}>No expiry</button>
          </div>
        </div>

        {kind !== 'other' && (
          <div className="field">
            <label>Notes (optional)</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Min odds 1.5, football only" maxLength={200} />
          </div>
        )}

        <button type="submit" className="btn-primary of-save" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add offer'}</button>
        {editing && (
          <div className="of-sheet-actions">
            <button type="button" className="btn-ghost" onClick={toggleUsed} disabled={busy}>{offer.status === 'used' ? 'Mark as not used' : 'Mark as used'}</button>
            <button type="button" className="btn-ghost of-del" onClick={() => setConfirmDel(true)} disabled={busy}>Delete</button>
          </div>
        )}
        {confirmDel && <ConfirmDialog title="Delete this offer?" confirmLabel="Delete" busy={busy} onConfirm={del} onCancel={() => setConfirmDel(false)} />}
      </form>
    </div>,
    document.body
  );
}

// ---------------------------------------------------------------- one row
function OfferRow({ o, currency, onOpen, onUsed, onBet }) {
  const ex = expiry(o);
  const k = KINDS.find((x) => x.key === o.kind) || KINDS[2];
  const live = o.status === 'active' && !o.expired;
  const sub = [o.bookmaker, o.kind !== 'other' ? o.note : ''].filter(Boolean).join(' · ');
  return (
    <div className={'of-row' + (live ? '' : ' of-dim')} role="button" tabIndex={0} onClick={() => onOpen(o)} onKeyDown={(e) => e.key === 'Enter' && onOpen(o)}>
      <span className="di-ic"><Icon name={k.icon} size={18} /></span>
      <span className="of-main">
        <span className="of-title">{titleOf(o, currency)}</span>
        <span className="of-sub">{sub && <>{sub}<i> · </i></>}<b className={'of-ex of-' + ex.tone}>{ex.text}</b></span>
      </span>
      {live && (
        <span className="of-acts" onClick={(e) => e.stopPropagation()}>
          {o.kind === 'boost' && <button type="button" className="of-btn of-primary" onClick={() => onBet(o)}>Place bet</button>}
          <button type="button" className="of-btn" onClick={() => onUsed(o)}>Used</button>
        </span>
      )}
    </div>
  );
}

export default function Offers() {
  const { user } = useAuth();
  if (user?.isGuest) return <MembersOnly what="offers" blurb="Keep track of your free bets and boosts so none run out unused." icon="gift" />;
  return <OffersPage />;
}

function OffersPage() {
  const { settings } = useSettings();
  const { activeId } = useTracker();
  const { startBetWith } = useAddBet();
  const toast = useToast();
  const currency = settings?.currency || 'GBP';
  const [data, setData] = useState(() => getCached('offers') ?? null);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState(null); // null | 'new' | offer
  const [showOld, setShowOld] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api.get('/offers');
      setData(d); setCached('offers', d); setFailed(false);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const offers = data?.offers || [];
  const { live, old } = useMemo(() => ({
    live: offers.filter((o) => o.status === 'active' && !o.expired).sort(byUrgency),
    old: offers.filter((o) => o.status === 'used' || o.expired),
  }), [offers]);
  const summary = data?.summary;
  const bookmakers = useMemo(() => {
    const fromBets = (getCached('bets:' + activeId)?.bets || []).map((b) => b.bookmaker);
    return [...new Set([...fromBets, ...offers.map((o) => o.bookmaker)].filter(Boolean))].sort();
  }, [offers, activeId]);

  const apply = (next) => { setData(next); setCached('offers', next); };
  const recompute = (list) => {
    const liveNow = list.filter((o) => o.status === 'active' && !o.expired);
    return {
      offers: list,
      summary: {
        activeCount: liveNow.length,
        freeBetTotal: Math.round(liveNow.filter((o) => o.kind === 'free_bet').reduce((s, o) => s + (o.amount || 0), 0) * 100) / 100,
        expiringSoon: liveNow.filter((o) => o.daysLeft != null && o.daysLeft <= 2).length,
      },
    };
  };
  const onSaved = (offer, wasEdit) => {
    const list = wasEdit ? offers.map((o) => (o.id === offer.id ? offer : o)) : [offer, ...offers];
    apply(recompute(list));
    setSheet(null);
    toast(wasEdit ? 'Saved' : 'Offer added', 'success');
  };
  const onDeleted = (id) => { apply(recompute(offers.filter((o) => o.id !== id))); setSheet(null); toast('Offer deleted'); };
  const markUsed = async (o) => {
    const before = offers;
    apply(recompute(offers.map((x) => (x.id === o.id ? { ...x, status: 'used', usedAt: new Date().toISOString() } : x))));
    try { await api.put('/offers/' + o.id, { status: 'used' }); load(); }
    catch { apply(recompute(before)); toast('Couldn’t update that.', 'error'); }
  };
  const placeBet = (o) => startBetWith({ bookmaker: o.bookmaker, boost: (o.boostPct || 0) / 100 });

  return (
    <div className="main of-page">
      <div className="page-head">
        <div>
          <h1>Offers</h1>
          <p>Free bets and boosts, so none run out unused.</p>
        </div>
        <button type="button" className="btn-primary" onClick={() => setSheet('new')}>+ Add offer</button>
      </div>

      {!data && !failed && <div className="center-pad"><Spinner /></div>}
      {!data && failed && (
        <div className="card center-pad"><p className="muted">Couldn’t load your offers. Check your connection.</p><button type="button" className="btn-primary" onClick={load}>Try again</button></div>
      )}

      {data && (
        <>
          {summary.activeCount > 0 && (
            <div className="of-summary">
              <div><span>Free bets to use</span><b>{money(summary.freeBetTotal, currency)}</b></div>
              <div><span>Active offers</span><b>{summary.activeCount}</b></div>
              <div className={summary.expiringSoon ? 'of-hot' : ''}><span>Running out soon</span><b>{summary.expiringSoon}</b></div>
            </div>
          )}

          {live.length === 0 && old.length === 0 ? (
            <div className="card of-empty">
              <span className="di-ic"><Icon name="gift" size={22} /></span>
              <h2>No offers yet</h2>
              <p>Add the free bets and boosts you’ve been given. We’ll show what’s running out first, and remind you the day before.</p>
              <button type="button" className="btn-primary" onClick={() => setSheet('new')}>+ Add your first offer</button>
            </div>
          ) : (
            <>
              {live.length > 0 ? (
                <div className="card of-list">
                  {live.map((o) => <OfferRow key={o.id} o={o} currency={currency} onOpen={setSheet} onUsed={markUsed} onBet={placeBet} />)}
                </div>
              ) : (
                <div className="card center-pad"><p className="muted" style={{ margin: 0 }}>Nothing active right now.</p></div>
              )}

              {old.length > 0 && (
                <>
                  <button type="button" className="of-old-toggle" onClick={() => setShowOld((v) => !v)} aria-expanded={showOld}>
                    Used or expired · {old.length}
                    <Icon name="chevron" size={16} className={showOld ? 'of-open' : ''} />
                  </button>
                  {showOld && (
                    <div className="card of-list">
                      {old.map((o) => <OfferRow key={o.id} o={o} currency={currency} onOpen={setSheet} onUsed={markUsed} onBet={placeBet} />)}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}

      {sheet && (
        <OfferSheet
          offer={sheet === 'new' ? null : sheet}
          bookmakers={bookmakers}
          onClose={() => setSheet(null)}
          onSaved={onSaved}
          onDeleted={onDeleted}
        />
      )}
    </div>
  );
}
