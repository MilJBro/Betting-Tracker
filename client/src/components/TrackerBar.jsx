import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useTracker } from '../context/TrackerContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { currencySymbol } from '../format.js';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';
import SideMenu from './SideMenu.jsx';

export default function TrackerBar() {
  const { trackers, active, activeId, pro, switchTo, create, update, remove } = useTracker();
  const { settings } = useSettings();
  const toast = useToast();
  const navigate = useNavigate();
  const [manage, setManage] = useState(false); // desktop modal
  const [drawer, setDrawer] = useState(false); // mobile drawer
  const [view, setView] = useState('list');    // drawer view: 'list' | 'edit' | 'new'
  const [name, setName] = useState('');
  const [bankroll, setBankroll] = useState('');
  const [newName, setNewName] = useState('');
  const [newBankroll, setNewBankroll] = useState('');
  const [busy, setBusy] = useState(false);
  const [delTarget, setDelTarget] = useState(null); // tracker pending delete confirmation

  const menuBtn = useRef(null);
  const drawerRef = useRef(null);
  const wasOpen = useRef(false);
  const overlayRef = useRef(null);
  const closingRef = useRef(false);
  const keyClose = useRef(false);
  const drag = useRef(null);

  // Esc closes the menu; focus moves into it on open and back to the menu
  // button on close, so keyboard and screen-reader users aren't left stranded.
  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { keyClose.current = true; closeDrawer(); } };
    window.addEventListener('keydown', onKey);
    drawerRef.current?.focus({ preventScroll: true }); // into the panel, with no ring on any one button
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer, view]);
  useEffect(() => {
    // Only hand focus back to the button after a keyboard close; after a touch it would leave a ring on it.
    if (wasOpen.current && !drawer && keyClose.current) menuBtn.current?.focus({ preventScroll: true });
    if (!drawer) keyClose.current = false;
    wasOpen.current = drawer;
  }, [drawer]);

  // Something that needs a tracker (like adding a bet with none) asks for the "New tracker" form.
  useEffect(() => {
    const open = () => { setNewName(''); setNewBankroll(''); setView('new'); setDrawer(true); };
    window.addEventListener('bt-new-tracker', open);
    return () => window.removeEventListener('bt-new-tracker', open);
  }, []);

  // Swipe right with your thumb (starting anywhere in the left two-thirds of the screen) to open the menu.
  // Left alone when it would clash with something else: a text field, a sheet, a chart, or a
  // row that scrolls sideways. The very edge is left for iOS's own "back" swipe.
  const openRef = useRef(openDrawer);
  openRef.current = openDrawer;
  const drawerOpenRef = useRef(false);
  drawerOpenRef.current = drawer;
  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 820px)');
    let g = null;
    const scrollsSideways = (el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (n.scrollWidth > n.clientWidth + 2) {
          const ox = getComputedStyle(n).overflowX;
          if (ox === 'auto' || ox === 'scroll') return true;
        }
      }
      return false;
    };
    const onStart = (e) => {
      g = null;
      if (!narrow.matches || drawerOpenRef.current || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX < 18 || t.clientX > window.innerWidth * 0.65) return; // not the left two-thirds (the very edge is iOS's back swipe)
      const el = e.target;
      if (!(el instanceof Element)) return;
      if (el.closest('input, textarea, select, .modal-overlay, .drawer-overlay, .recharts-wrapper, .csv-menu-backdrop, .data-menu-backdrop')) return;
      if (document.querySelector('.modal-overlay, .drawer-overlay')) return;
      if (el.closest('[data-swd-settle]')) return; // a row that uses a right swipe for W / L
      if (scrollsSideways(el)) return;
      g = { x: t.clientX, y: t.clientY };
    };
    const onMove = (e) => {
      if (!g) return;
      const t = e.touches[0];
      const dx = t.clientX - g.x, dy = t.clientY - g.y;
      if (Math.abs(dy) > 28 && Math.abs(dy) > Math.abs(dx)) { g = null; return; } // it's a scroll
      if (dx > 56 && dx > Math.abs(dy) * 2) { g = null; openRef.current(); }
    };
    const end = () => { g = null; };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: true });
    document.addEventListener('touchend', end, { passive: true });
    document.addEventListener('touchcancel', end, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', end);
    };
  }, []);

  if (!active) return null;
  const sym = currencySymbol(settings?.currency || 'GBP');
  // After deleting your last tracker a hidden empty stand-in stays behind; it doesn't count as one you have.
  const realTrackers = trackers.filter((t) => !t.placeholder);
  const canAdd = pro || realTrackers.length === 0;

  const prepEdit = () => { setName(active.name); setBankroll(String(active.bankroll_start || 0)); };
  const prepNew = () => { setNewName(''); setNewBankroll(''); };

  // Opens the desktop modal (which shows both edit + create).
  function openManage() { prepEdit(); prepNew(); setManage(true); }
  // Close whichever surface is open and return the drawer to its list view.
  function finish() { setManage(false); setView('list'); }

  // Closing the menu slides it away (and fades the dim) as smoothly as it slid in, instead of vanishing.
  function closeDrawer() {
    if (closingRef.current) return;
    const panel = drawerRef.current, ov = overlayRef.current;
    if (!panel || !ov) { setDrawer(false); return; }
    closingRef.current = true;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const ms = reduce ? 0 : 240;
    panel.style.animation = 'none';
    void panel.offsetWidth; // start from where the panel is now (e.g. mid-drag)
    panel.style.transition = `transform ${ms}ms cubic-bezier(.3,.7,.3,1)`;
    panel.style.transform = 'translateX(-115%)';
    ov.style.animation = 'none';
    ov.style.transition = `opacity ${ms}ms ease`;
    ov.style.opacity = '0';
    setTimeout(() => { closingRef.current = false; setDrawer(false); }, ms);
  }

  // Drag the menu closed with your thumb: it follows your finger, then either flies away or springs back.
  function dragStart(e) {
    if (closingRef.current || e.touches.length !== 1) { drag.current = null; return; }
    const t = e.touches[0];
    drag.current = { x: t.clientX, y: t.clientY, t: Date.now(), on: false };
  }
  function dragMove(e) {
    const d = drag.current, panel = drawerRef.current, ov = overlayRef.current;
    if (!d || !panel || !ov) return;
    const t = e.touches[0];
    const dx = t.clientX - d.x, dy = t.clientY - d.y;
    if (!d.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag.current = null; return; } // scrolling the menu
      if (dx < -8 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        d.on = true;
        panel.style.animation = 'none';
        panel.style.transition = 'none';
        ov.style.animation = 'none';
        ov.style.transition = 'none';
      } else return;
    }
    const w = panel.offsetWidth || 300;
    const x = Math.min(0, dx);
    panel.style.transform = `translateX(${x}px)`;
    ov.style.opacity = String(1 - Math.min(1, -x / w) * 0.9);
  }
  function dragEnd(e) {
    const d = drag.current; drag.current = null;
    const panel = drawerRef.current, ov = overlayRef.current;
    if (!d || !d.on || !panel || !ov) return;
    const t = e.changedTouches?.[0];
    const dx = t ? t.clientX - d.x : 0;
    const v = dx / Math.max(1, Date.now() - d.t); // px per ms, negative = leftward
    const w = panel.offsetWidth || 300;
    if (-dx > w * 0.3 || v < -0.5) { closeDrawer(); return; }
    // Not far enough: spring back.
    panel.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)';
    panel.style.transform = 'translateX(0)';
    ov.style.transition = 'opacity .22s ease';
    ov.style.opacity = '1';
  }

  function openDrawer() { setView('list'); setDrawer(true); }


  async function saveActive() {
    setBusy(true);
    try {
      await update(active.id, { name: name.trim() || active.name, bankroll_start: Number(bankroll) || 0 });
      toast('Tracker updated', 'success');
      finish();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  }

  // Multiple trackers is a Pro feature — send free accounts to Plans instead.
  function goPlansForTracker() {
    finish();
    setDrawer(false);
    toast('Multiple trackers is a Pro feature', 'info');
    navigate('/pricing');
  }

  async function createTracker() {
    if (!canAdd) { goPlansForTracker(); return; }
    setBusy(true);
    try {
      await create(newName.trim() || 'New tracker', Number(newBankroll) || 0);
      toast('Tracker created', 'success');
      finish();
    } catch (e) {
      if (e.status === 402 || e.data?.upgrade) {
        goPlansForTracker();
      } else { toast(e.message, 'error'); }
    } finally { setBusy(false); }
  }

  // Native confirm() is unreliable in an installed PWA (iOS may suppress it),
  // so we use an in-app confirmation dialog instead. Deletes whichever tracker
  // was tapped (from the list) or the active one (from Manage).
  async function removeTracker() {
    if (!delTarget) return;
    setBusy(true);
    try {
      await remove(delTarget.id);
      toast('Tracker deleted');
      setDelTarget(null);
      finish();
      setDrawer(false);
    } catch (e) { toast(e.message, 'error'); setDelTarget(null); } finally { setBusy(false); }
  }

  // Shared form bodies — used in the mobile drawer views and the desktop modal.
  const editBody = (
    <>
      <div className="field"><label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="field">
        <label>Starting bankroll</label>
        <div className="input-prefix">
          <span className="input-prefix-sym">{sym}</span>
          <input type="number" min="0" step="0.01" value={bankroll} onChange={(e) => setBankroll(e.target.value)} />
        </div>
      </div>
      <div className="row" style={{ gap: 8, marginTop: 4 }}>
        <button className="btn-primary" onClick={saveActive} disabled={busy}>Save changes</button>
        <button
          className="btn-danger btn-sm"
          onClick={() => setDelTarget(active)}
          disabled={busy}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <Icon name="trash" size={15} /> Delete
        </button>
      </div>
    </>
  );

  const newBody = (
    <>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
        Keep separate trackers — one per tipster, say — so their bets never mix.{' '}
        {!canAdd && <span className="badge" style={{ textTransform: 'none' }}>Pro</span>}
      </p>
      <div className="field">
        <label>Tracker name</label>
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Tipster A" maxLength={60} />
      </div>
      <div className="field">
        <label>Starting bankroll <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></label>
        <div className="input-prefix">
          <span className="input-prefix-sym">{sym}</span>
          <input type="number" min="0" step="0.01" value={newBankroll} placeholder="e.g. 500" onChange={(e) => setNewBankroll(e.target.value)} />
        </div>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>Currency, odds format and unit size are shared across all your trackers.</p>
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn-primary" onClick={createTracker} disabled={busy}>Create tracker</button>
      </div>
    </>
  );

  return (
    <>
      <div className="tracker-bar">
        {/* Mobile: hamburger opens the tracker drawer; the logo is centred. */}
        <button ref={menuBtn} className="tb-menu" onClick={openDrawer} aria-label="Open menu" aria-haspopup="true" aria-expanded={drawer}>
          <span className="tb-menu-lines"><span /><span /><span /></span>
        </button>
        <Logo />
        <span className="tb-spacer" aria-hidden="true" />

        {/* Desktop: the inline tracker switcher + Manage (the sidebar holds the logo). */}
        <div className="tracker-switch">
          <span className="tsw-ic"><Icon name="layers" size={18} /></span>
          <div className="tsw-body">
            <span className="tsw-label">Tracker{realTrackers.length > 1 ? ` · ${realTrackers.length}` : ''}</span>
            <span className="tsw-name">{active.placeholder ? 'No tracker yet' : active.name}</span>
          </div>
          <span className="tsw-chev"><Icon name="chevron" size={18} /></span>
          <select value={activeId} onChange={(e) => switchTo(e.target.value)} className="tsw-native" aria-label="Switch tracker">
            {trackers.map((t) => <option key={t.id} value={t.id}>{t.placeholder ? 'No tracker yet' : t.name}</option>)}
          </select>
        </div>
        <button className="btn-ghost btn-sm tsw-manage" onClick={openManage}>Manage</button>
      </div>

      {drawer && (
        <div
          ref={overlayRef}
          className="drawer-overlay"
          onMouseDown={closeDrawer}
          onTouchStart={dragStart}
          onTouchMove={dragMove}
          onTouchEnd={dragEnd}
          onTouchCancel={dragEnd}
        >
          <aside
            ref={drawerRef}
            className="drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            tabIndex={-1}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {view === 'list' ? (
              <SideMenu
                onClose={closeDrawer}
                onNewTracker={() => { if (!canAdd) { goPlansForTracker(); return; } prepNew(); setView('new'); }}
                onManageTracker={() => { prepEdit(); setView('edit'); }}
                onDeleteTracker={(t) => setDelTarget(t)}
              />
            ) : (
              <>
                <div className="drawer-head">
                  <button className="drawer-back" type="button" onClick={() => setView('list')} aria-label="Back to menu">
                    <span className="drawer-back-chev" aria-hidden="true">‹</span> Back
                  </button>
                  <button className="sm-close" type="button" onClick={closeDrawer} aria-label="Close menu"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
                </div>
                <h2 className="drawer-title">{view === 'new' ? 'New tracker' : 'Manage tracker'}</h2>
                <div className="drawer-form">{view === 'edit' ? editBody : newBody}</div>
              </>
            )}
          </aside>
        </div>
      )}

      {delTarget && createPortal(
        <div className="modal-overlay" style={{ zIndex: 90, alignItems: 'center' }} onMouseDown={() => !busy && setDelTarget(null)}>
          <div className="modal tracker-confirm" onMouseDown={(e) => e.stopPropagation()}>
            <div className="tc-ic"><Icon name="trash" size={24} /></div>
            <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>Delete “{delTarget.name}”?</h2>
            <p className="muted" style={{ margin: '0 auto', fontSize: 14, lineHeight: 1.5 }}>
              This permanently deletes this tracker and every bet in it. You can’t get it back.
              {realTrackers.length <= 1 && ' It’s your only tracker, so you’ll have none until you create a new one.'}
            </p>
            <div className="row" style={{ gap: 10, marginTop: 20 }}>
              <button className="btn-ghost" style={{ flex: 1 }} onClick={() => setDelTarget(null)} disabled={busy}>Cancel</button>
              <button className="btn-danger" style={{ flex: 1 }} onClick={removeTracker} disabled={busy}>
                {busy ? 'Deleting…' : 'Delete tracker'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {manage && (
        <div className="modal-overlay" onMouseDown={() => !busy && setManage(false)}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="row spread" style={{ marginBottom: 18 }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>Manage trackers</h2>
              <button className="btn-ghost btn-sm" type="button" onClick={() => setManage(false)}>✕</button>
            </div>
            <h3 className="section-title">This tracker</h3>
            {editBody}
            <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
              <h3 className="section-title">New tracker</h3>
              {newBody}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
