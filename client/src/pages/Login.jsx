import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import AuthPanel from '../components/AuthPanel.jsx';
import Logo from '../components/Logo.jsx';
import PlanCards from '../components/PlanCards.jsx';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { FEATURES as FLAGS } from '../features.js';
import { REVIEWS } from '../reviews.js';
import TipChat from '../components/TipChat.jsx';
import InstallLink from '../components/InstallLink.jsx';

// Real screens from the app (sample bets), cropped to the top in CSS.
const STEPS = [
  { title: 'Add the bet', body: 'Type it in, scan the slip or forward the tip. Sport, selection, stake and odds, all in one place.' },
  { title: 'Mark it won or lost', body: 'One tap when the result’s in. Your profit, ROI and win rate work themselves out.' },
  { title: 'See what’s working', body: 'Your record builds up month by month, so you can spot which bets pay and which don’t.' },
];

// One review at a time, swipeable, with arrows (on wider screens) and dots that always match the card shown.
// Real reviews only, see reviews.js.
function ReviewCarousel({ reviews }) {
  const scroller = useRef(null);
  const [active, setActive] = useState(0);
  const GAP = 16;
  const step = () => (scroller.current ? scroller.current.clientWidth + GAP : 1);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    setActive(Math.max(0, Math.min(reviews.length - 1, Math.round(el.scrollLeft / step()))));
  };
  const goTo = (i) => {
    const el = scroller.current;
    if (el) el.scrollTo({ left: i * step(), behavior: 'smooth' });
  };

  return (
    <div className="lp-carousel">
      <div className="lp-review-row" ref={scroller} onScroll={onScroll}>
        {reviews.map((r) => (
          <figure className="lp-review" key={r.name + r.quote.slice(0, 24)}>
            {r.rating >= 1 && (
              <div className="lp-stars" role="img" aria-label={`${r.rating} out of 5 stars`}>
                {'★'.repeat(Math.min(5, Math.round(r.rating)))}
              </div>
            )}
            <blockquote>{r.quote}</blockquote>
            <figcaption>
              <span className="lp-review-name">{r.name}</span>
              {r.detail && <span className="lp-review-detail">{r.detail}</span>}
            </figcaption>
          </figure>
        ))}
      </div>
      {reviews.length > 1 && (
        <div className="lp-review-nav">
          <button type="button" className="lp-arrow" onClick={() => goTo(Math.max(0, active - 1))} disabled={active === 0} aria-label="Previous review">‹</button>
          <div className="lp-review-dots" role="tablist" aria-label="Reviews">
            {reviews.map((r, i) => (
              <button
                key={r.name + i}
                type="button"
                className={active === i ? 'on' : ''}
                onClick={() => goTo(i)}
                aria-label={`Review ${i + 1} of ${reviews.length}`}
                aria-selected={active === i}
              />
            ))}
          </div>
          <button type="button" className="lp-arrow" onClick={() => goTo(Math.min(reviews.length - 1, active + 1))} disabled={active === reviews.length - 1} aria-label="Next review">›</button>
        </div>
      )}
    </div>
  );
}

// The home page: a marketing landing that introduces Betbooks, then invites
// the visitor to create an account or log in.
export default function Login() {
  const [mode, setMode] = useState('login');
  const [pricing, setPricing] = useState(null);
  const [billingInterval, setBillingInterval] = useState('monthly');
  const { startGuest } = useAuth();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');

  useEffect(() => { api.get('/pricing').then(setPricing).catch(() => {}); }, []);

  // Reveal sections as they scroll into view (skipped for reduced-motion users
  // via CSS — the hidden state only applies under prefers-reduced-motion: no-preference).
  useEffect(() => {
    const els = document.querySelectorAll('.reveal');
    if (!els.length || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      }
    }, { threshold: 0.1, rootMargin: '0px 0px -6% 0px' });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  // "Get started": straight into the questions as a guest. If that ever fails, fall back to the sign-up form.
  async function begin() {
    if (!FLAGS.guestStart) return goAuth('register');
    setStarting(true); setStartError('');
    try { await startGuest(); }
    catch { setStartError('Couldn’t start just now. Check your connection and try again.'); setStarting(false); }
  }

  function goAuth(m) {
    setMode(m);
    document.getElementById('get-started')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <div className="landing-wrap">
      <div className="landing">
        <div className="lp-topbar">
          <Logo />
          <button type="button" className="lp-login" onClick={() => goAuth('login')}>Log in</button>
        </div>

        <section className="lp-hero">
          <div className="lp-hero-text">
            <h1>The betting tracker for serious punters</h1>
            <p className="sub">
              Log bets in seconds and see your profit, ROI and win rate across every sport,
              bookmaker and tipster. Your full betting record, in one place.
            </p>
            <button type="button" className="btn-primary lp-go" onClick={begin} disabled={starting}>{starting ? 'Starting…' : 'Get started'}</button>
            {startError && <div className="error-banner" style={{ marginTop: 12 }}>{startError}</div>}
            <p className="lp-plain">Free to use. No ads, no gambling promotions.</p>
            {FLAGS.guestStart && <p className="lp-fine">No account needed to start. By continuing you confirm you’re 18 or over and agree to our <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.</p>}
          </div>
          <div className="lp-shots" aria-hidden="true">
            <img className="lp-shot" src="/screenshots/home-narrow.png" alt="" width="780" height="1688" />
            <img className="lp-shot lp-shot-2" src="/screenshots/bets-narrow.png" alt="" width="780" height="1688" />
            <span className="lp-sample">Sample data</span>
          </div>
        </section>

        {/* The Telegram bot: the feature most people will pay for, so it gets its own section. */}
        {pricing?.telegram !== false && (
        <section className="lp-sec lp-tg reveal">
          <div className="lp-tg-text">
            <h2>Forward a tip and it’s tracked</h2>
            <p className="lp-tg-p">
              Follow tipsters on Telegram? Send their tip, or a screenshot of a bet, to the Betbooks Telegram bot.
              It reads the selection, odds and stake and adds the bet for you, with an Undo button if it gets one wrong.
            </p>
            <ul className="lp-tg-list">
              <li>Works with tips and bet slips</li>
              <li>Settle a bet with one tap, right in Telegram</li>
              <li>5 free tip reads a month, unlimited on Pro</li>
            </ul>
            <button type="button" className="btn-ghost lp-go" onClick={begin} disabled={starting}>{starting ? 'Starting…' : 'Try it free'}</button>
          </div>
          <div className="lp-tg-chat" aria-hidden="true">
            <div className="lp-tg-top">Betbooks bot</div>
            <TipChat />
            <span className="lp-sample">Illustration</span>
          </div>
        </section>
        )}

        <section className="lp-sec reveal">
          <h2>How it works</h2>
          <ol className="lp-steps">
            {STEPS.map((s, i) => <li key={s.title}><b aria-hidden="true">{i + 1}</b><div><h3>{s.title}</h3><p>{s.body}</p></div></li>)}
          </ol>
        </section>

        {/* Reviews: real user quotes only (see reviews.js). Hidden while empty. */}
        {REVIEWS.length > 0 && (
          <section className="lp-sec lp-reviews reveal">
            <h2>What people say</h2>
            <ReviewCarousel reviews={REVIEWS} />
          </section>
        )}

        <section className="lp-sec reveal">
          <h2>Start free, go Pro when you want more</h2>
          <PlanCards
            priceLabel={pricing?.priceLabel || ''}
            priceLabelAnnual={pricing?.priceLabelAnnual || ''}
            annualSave={pricing?.annualSave || ''}
            interval={billingInterval}
            onInterval={setBillingInterval}
            proButton={<button className="btn-primary pl-cta" onClick={begin}>{pricing?.trialDays > 0 ? `Start free, try Pro for ${pricing.trialDays} days` : 'Start free'}</button>}
            proFine="Start with Free. Upgrade any time from inside the app, and cancel any time."
          />
        </section>

        <section className="lp-sec lp-auth" id="get-started">
          <h2>{FLAGS.guestStart ? 'Log in or sign up' : 'Get started'}</h2>
          <AuthPanel mode={mode} onMode={setMode} />
        </section>

        <InstallLink />

        <footer className="lp-foot">
          <nav><Link to="/calculators">Calculators</Link><Link to="/blog">Guides</Link><Link to="/terms">Terms</Link><Link to="/privacy">Privacy</Link></nav>
          <p>18+ only. Please gamble responsibly: <a href="https://www.begambleaware.org/" target="_blank" rel="noopener noreferrer">BeGambleAware</a></p>
        </footer>
      </div>
    </div>
  );
}
