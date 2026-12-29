import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import AuthPanel from '../components/AuthPanel.jsx';
import Logo from '../components/Logo.jsx';
import PlanCards from '../components/PlanCards.jsx';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { FEATURES as FLAGS } from '../features.js';
import { REVIEWS } from '../reviews.js';
import InstallLink from '../components/InstallLink.jsx';

const FEATURES = [
  {
    title: 'Track every bet',
    body: 'Log your bets in seconds and keep everything in one place.',
    icon: <><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="3" /><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" /></>,
  },
  {
    title: 'See your real performance',
    body: 'Understand your ROI, win rate and profit at a glance.',
    icon: <><path d="M4 20h16" /><path d="M7 20v-4M12 20v-8M17 20v-5" /><path d="M14.4 6.6L17 4l2.6 2.6" /><path d="M17 4v6" /></>,
  },
  {
    title: 'Build your record',
    body: 'Stay consistent, spot trends and improve over time.',
    icon: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 9.5h17M8 3v3.5M16 3v3.5" /></>,
  },
];

// Real screens from the app (sample bets), cropped to the top in CSS.
const SCREENS = [
  { src: '/screenshots/bets-narrow.png' },
  { src: '/screenshots/home-narrow.png', main: true },
  { src: '/screenshots/add-bet-narrow.png' },
];

const STEPS = [
  'Add a bet in seconds — sport, selection, stake and odds.',
  "Mark it won or lost with one tap when the result's in.",
  'Watch your profit and win rate build up automatically.',
];

function FeatureIcon({ children }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

// One review at a time, swipeable, with arrows (on wider screens) and dots that always match the card shown.
// Real reviews only, see reviews.js.
function ReviewCarousel({ reviews }) {
  const scroller = useRef(null);
  const [active, setActive] = useState(0);
  const GAP = 14;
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
            <span className="lp-quote-mark" aria-hidden="true">“</span>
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

        <section className="lp-hero reveal">
          <div className="lp-hero-text">
            <div className="lp-eyebrow">Betting Tracker</div>
            <h1>The betting tracker<br /><span className="lp-h-accent">for serious punters.</span></h1>
            <p className="sub">
              Log bets in seconds and see your profit, ROI and win rate across every sport,
              bookmaker and tipster. Your full betting record, in one place.
            </p>
            <div className="lp-cta">
              <button type="button" className="btn-primary lp-cta-main" onClick={begin} disabled={starting}>{starting ? 'Starting…' : 'Get started'}</button>
              <button type="button" className="btn-ghost lp-cta-alt" onClick={() => goAuth('login')}>Log in</button>
            </div>
            {startError && <div className="error-banner" style={{ marginTop: 12 }}>{startError}</div>}
            {FLAGS.guestStart && <p className="lp-fine">No account needed to start. By continuing you confirm you’re 18 or over and agree to our <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.</p>}
            <ul className="lp-trust">
              <li>No ads</li><li>No gambling promotions</li><li>Free to use</li>
            </ul>
          </div>
          <div className="lp-showcase" aria-hidden="true">
            <div className="lp-phones">
              {SCREENS.map((sc) => (
                <img key={sc.src} className={'lp-phone' + (sc.main ? ' lp-phone-main' : '')} src={sc.src} alt="" width="780" height="1100" loading={sc.main ? 'eager' : 'lazy'} />
              ))}
            </div>
            <div className="lp-sample">Sample data</div>
          </div>
        </section>

        <section className="lp-featrow">
          {FEATURES.map((f, i) => (
            <div key={f.title} className="lp-feat3 reveal" style={{ transitionDelay: `${i * 0.08}s` }}>
              <div className="lp-feat3-ic"><FeatureIcon>{f.icon}</FeatureIcon></div>
              <div className="lp-feat3-txt">
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </div>
            </div>
          ))}
        </section>

        {/* The Telegram bot: the feature most people will pay for, so it gets its own section. */}
        {pricing?.telegram !== false && (
        <section className="lp-sec lp-tg reveal">
          <div className="lp-tg-text">
            <div className="lp-eyebrow">Telegram bot</div>
            <h2 className="lp-tg-h">Forward a tip. <span className="lp-h-accent">It’s tracked.</span></h2>
            <p className="lp-tg-p">
              Follow tipsters on Telegram? Send their tip, or a screenshot of a bet, to the Betbooks bot.
              It reads the selection, odds and stake and adds the bet for you, with an Undo button if it gets one wrong.
            </p>
            <ul className="lp-tg-list">
              <li>Works with tips and bet slips</li>
              <li>Settle a bet with one tap, right in Telegram</li>
              <li>5 free tip reads a month, unlimited on Pro</li>
            </ul>
            <button type="button" className="btn-primary lp-cta-main" onClick={begin} disabled={starting}>{starting ? 'Starting…' : 'Try it free'}</button>
          </div>
          <div className="lp-tg-chat" aria-hidden="true">
            <div className="lp-tg-top"><span className="lp-tg-av"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 3 2 11l6 2.5L10 21l3.5-4.5L19 20z" /></svg></span>Betbooks bot</div>
            <div className="lp-tg-msg lp-tg-in"><small>Forwarded tip</small>Arsenal to beat Spurs @ 1.95. 1pt.</div>
            <div className="lp-tg-msg lp-tg-bot"><b>✅ Added to Betbooks</b><br />Arsenal to win · 1.95 · 1pt<span className="lp-tg-undo">Undo</span></div>
            <div className="lp-sample" style={{ position: 'static', marginTop: 10 }}>Illustration</div>
          </div>
        </section>
        )}

        <section className="lp-sec reveal">
          <div className="lp-sec-title">How it works</div>
          <div className="lp-steps">
            {STEPS.map((s, i) => (
              <div key={i} className="lp-step"><div className="lp-n">{i + 1}</div><div className="lp-t">{s}</div></div>
            ))}
          </div>
        </section>

        {/* Reviews: real user quotes only (see reviews.js). Hidden while empty. */}
        {REVIEWS.length > 0 && (
          <section className="lp-sec lp-reviews reveal">
            <div className="lp-sec-title">What people say</div>
            <ReviewCarousel reviews={REVIEWS} />
          </section>
        )}

        <div className="lp-pricing reveal">
          <div className="lp-pricing-eyebrow">Pricing</div>
          <h2 className="lp-pricing-h">Start free. <span className="lp-h-accent">Go Pro</span> when you want more.</h2>
          <p className="lp-pricing-sub">
            Free forever for the essentials{pricing?.trialDays > 0 ? ` — or try Pro free for ${pricing.trialDays} days` : ''}.
            Upgrade any time for full stats, unlimited scans and more.
          </p>
          <PlanCards
            priceLabel={pricing?.priceLabel || ''}
            priceLabelAnnual={pricing?.priceLabelAnnual || ''}
            annualSave={pricing?.annualSave || ''}
            interval={billingInterval}
            onInterval={setBillingInterval}
            freeButton={<button className="btn-ghost plan-cta" onClick={begin}>Start free</button>}
            proButton={<button className="btn-primary plan-cta" onClick={begin}>
              {pricing?.trialDays > 0 ? `Start free — try Pro for ${pricing.trialDays} days` : 'Create free account'}
            </button>}
            proFine={<p className="muted plan-fine">Create a free account first — upgrade to Pro anytime from the app.</p>}
          />
        </div>

        <section className="lp-sec lp-auth" id="get-started">
          <div className="lp-sec-title">{FLAGS.guestStart ? 'Log in or sign up' : 'Get started'}</div>
          <AuthPanel mode={mode} onMode={setMode} />
        </section>

        <InstallLink />

        <p className="muted" style={{ textAlign: 'center', fontSize: 12, marginTop: 18 }}>
          Free to use · Please gamble responsibly ·{' '}
          <a href="https://www.begambleaware.org/" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>BeGambleAware</a>
        </p>
        <p className="muted" style={{ textAlign: 'center', fontSize: 12, marginTop: 6 }}>
          <Link to="/calculators" style={{ color: 'inherit' }}>Calculators</Link> ·{' '}
          <Link to="/blog" style={{ color: 'inherit' }}>Guides</Link> ·{' '}
          <Link to="/terms" style={{ color: 'inherit' }}>Terms</Link> ·{' '}
          <Link to="/privacy" style={{ color: 'inherit' }}>Privacy</Link>
        </p>
      </div>
    </div>
  );
}
