import { useEffect, useState } from 'react';
import { track } from '../analytics.js';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { currencySymbol } from '../format.js';
import Logo from '../components/Logo.jsx';
import Icon from '../components/Icon.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { personalise } from '../personalise.js';
import { usePlan } from '../usePlan.js';

// A short, friendly first-run flow: a warm welcome, a few questions that
// actually tailor the app, a couple of quick preferences, one setup step for
// bankroll, then a nudge to add the very first bet — the real "aha" moment.
const SPORTS = ['Football', 'Horse Racing', 'Tennis', 'Basketball', 'Cricket', 'Golf', 'Esports', 'Other'];

// Only questions we do something with: how you bet (turns on the tipster
// field), what you bet on (seeds sport suggestions), and your goal (sets the
// tone). The old, unused frequency/experience questions were dropped.
const QUESTIONS = [
  {
    key: 'trackingStyle',
    title: 'How do you bet?',
    subtitle: 'Pick any that apply.',
    options: [
      { value: 'own', label: 'I track my own bets' },
      { value: 'tipster', label: 'I follow tipsters' },
    ],
  },
  {
    key: 'sports',
    title: 'What do you bet on?',
    subtitle: 'Pick any that apply — we’ll suggest these first.',
    options: SPORTS.map((s) => ({ value: s, label: s })),
  },
  {
    key: 'volume',
    single: true,
    title: 'How many bets do you place in a week?',
    subtitle: 'A rough idea is fine.',
    options: [
      { value: 'few', label: '1 to 5' },
      { value: 'some', label: '6 to 20' },
      { value: 'lots', label: 'More than 20' },
    ],
  },
  {
    key: 'goal',
    title: 'What do you want from Betbooks?',
    subtitle: 'Pick any that apply.',
    options: [
      { value: 'profit', label: 'Make a long-term profit' },
      { value: 'discipline', label: 'Stay disciplined with my staking' },
      { value: 'analyse', label: 'Understand my performance' },
      { value: 'fun', label: 'Just track it for fun' },
    ],
  },
];

// The ordered screens. welcome + done bookend the "work" steps (the questions,
// the Telegram question, quick prefs and bankroll setup), which are the ones the progress bar counts.
// The Telegram screen only appears when the bot is switched on.
const buildPhases = (telegramOn) => [
  { type: 'welcome' },
  ...QUESTIONS.map((q) => ({ type: 'question', q })),
  ...(telegramOn ? [{ type: 'telegram' }] : []),
  { type: 'prefs' },
  { type: 'setup' },
  { type: 'done' },
];
const WORK = ['question', 'telegram', 'prefs', 'setup'];

const WELCOME_POINTS = [
  { icon: 'camera', title: 'Log a bet in seconds', body: 'Type it in, or snap a photo of the slip and we read it for you.' },
  { icon: 'trend', title: 'See your real numbers', body: 'Profit, ROI and win rate worked out automatically — no spreadsheets.' },
  { icon: 'sliders', title: 'Built around how you bet', body: 'Your sports, your stats, your dashboard.' },
];

export default function Onboarding() {
  const { settings, save } = useSettings();
  const { user } = useAuth();
  const { ent } = usePlan();
  const navigate = useNavigate();
  const [i, setI] = useState(0);
  const [telegramOn, setTelegramOn] = useState(false); // is the bot switched on? (public, so it works for guests too)
  useEffect(() => { api.get('/pricing').then((d) => setTelegramOn(!!d?.telegram)).catch(() => {}); }, []);
  const [tg, setTg] = useState(null); // 'yes' | 'no' | null (not answered)
  const PHASES = buildPhases(telegramOn);
  const totalWork = PHASES.filter((p) => WORK.includes(p.type)).length;
  const prefsIndex = PHASES.findIndex((p) => p.type === 'prefs');
  const [answers, setAnswers] = useState({ trackingStyle: [], sports: [], volume: [], goal: [] });
  const [prefs, setPrefs] = useState({
    currency: settings?.currency || 'GBP',
    oddsFormat: settings?.oddsFormat || 'decimal',
    bankroll: settings?.bankroll?.starting || '',
    unitSize: settings?.staking && settings.staking.mode !== 'currency' ? (settings.staking.unitSize ?? '') : '',
    trackerName: '',
  });
  const [saving, setSaving] = useState(false);

  const phase = PHASES[i];
  // Note each screen as it appears, so Insights can show where people stop. Just a screen name, never an answer.
  const stepName = phase.type === 'question' ? `q-${PHASES.slice(0, i).filter((p) => p.type === 'question').length + 1}` : phase.type;
  useEffect(() => { track(`/onboarding/${stepName}`, 'step'); }, [stepName]);
  const followsTipsters = (answers.trackingStyle || []).includes('tipster');
  const wantsTelegram = telegramOn && (tg ? tg === 'yes' : followsTipsters); // people who follow tipsters start on "yes"
  const plan = personalise(answers, { pro: !!ent?.pro }); // what their answers set up (shown on the last screen)
  const firstName = user?.isGuest ? '' : (user?.username || '').trim().split(/\s+/)[0];

  function toggleMulti(key, value, single = false) {
    setAnswers((a) => {
      const cur = a[key] || [];
      if (single) return { ...a, [key]: cur.includes(value) ? [] : [value] }; // pick one (tap it again to clear)
      return { ...a, [key]: cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value] };
    });
  }

  // Save everything at the very end, then land on the dashboard — optionally
  // opening the Add-bet slip so the first thing they do is log a bet.
  // target: true = open the Add-bet slip, 'telegram' = go and connect the bot, anything else = just the dashboard.
  async function complete(target) {
    setSaving(true);
    const a = answers;
    const followsTipster = (a.trackingStyle || []).includes('tipster');
    const unit = Number(prefs.unitSize);
    const usesUnits = prefs.unitSize !== '' && unit > 0;
    const plan = personalise(a, { pro: !!ent?.pro });
    const next = {
      ...settings,
      currency: prefs.currency,
      oddsFormat: prefs.oddsFormat,
      bankroll: { ...settings.bankroll, starting: Number(prefs.bankroll) || 0 },
      staking: usesUnits ? { ...settings.staking, mode: 'both', unitSize: unit } : settings.staking,
      // The answers shape the starting layout (see personalise.js). All of it can be changed later.
      fields: { ...settings.fields, tipster: followsTipster || settings.fields.tipster, ...(plan.hideSport ? { sport: false } : {}) },
      ...(plan.dashTiles ? { dashTiles: plan.dashTiles } : {}),
      defaults: { ...settings.defaults, ...(plan.defaultSport ? { sport: plan.defaultSport } : {}) },
      profile: {
        ...settings.profile,
        onboarded: true,
        trackingStyle: a.trackingStyle,
        sports: a.sports,
        goal: a.goal,
        volume: plan.volume,
        telegram: telegramOn ? (wantsTelegram ? 'yes' : 'no') : '',
      },
    };
    try {
      // Seed the first tracker (name + bankroll) BEFORE flipping onboarded —
      // that flip mounts the tracker bar, which then loads the renamed tracker.
      const bk = Number(prefs.bankroll) || 0;
      const trackerName = prefs.trackerName.trim();
      if (bk > 0 || trackerName) {
        const d = await api.get('/trackers').catch(() => null);
        const first = d?.trackers?.[0];
        if (first) {
          const body = {};
          if (bk > 0) body.bankroll_start = bk;
          if (trackerName) body.name = trackerName;
          await api.put(`/trackers/${first.id}`, body).catch(() => {});
        }
      }
      await save(next);
      navigate(target === 'telegram' ? '/account?open=telegram' : '/' + (target ? '?firstbet=1' : ''), { replace: true });
    } finally {
      setSaving(false);
    }
  }

  // Which "work" step number we're on (for the progress bar); 0 on welcome/done.
  const workNo = WORK.includes(phase.type)
    ? PHASES.slice(0, i + 1).filter((p) => WORK.includes(p.type)).length
    : 0;

  return (
    <div className="auth-wrap">
      <div className="onboard">
        <div className="brand" style={{ justifyContent: 'center', marginBottom: 18 }}>
          <Logo />
        </div>

        {workNo > 0 && (
          <div className="onboard-progress">
            {Array.from({ length: totalWork }).map((_, k) => (
              <span key={k} className={`dot ${k < workNo ? 'on' : ''}`} />
            ))}
          </div>
        )}

        {/* ---- Welcome ---- */}
        {phase.type === 'welcome' && (
          <div className="card onb-welcome">
            <h2>Welcome{firstName ? `, ${firstName}` : ''}.</h2>
            <p className="muted onb-lead">Let’s set Betbooks up around how you bet. Takes about a minute.</p>
            <div className="onb-vps">
              {WELCOME_POINTS.map((p) => (
                <div key={p.title} className="onb-vp">
                  <span className="onb-vp-ic"><Icon name={p.icon} size={18} /></span>
                  <div><strong>{p.title}</strong><span className="muted">{p.body}</span></div>
                </div>
              ))}
            </div>
            <button className="btn-primary" style={{ width: '100%' }} onClick={() => setI(1)}>Get started</button>
          </div>
        )}

        {/* ---- Questions ---- */}
        {phase.type === 'question' && (
          <div className="card">
            <div className="onb-step">Step {workNo} of {totalWork}</div>
            <h2 style={{ margin: '6px 0 4px', fontSize: 22 }}>{phase.q.title}</h2>
            <p className="muted" style={{ margin: '0 0 16px', fontSize: 14 }}>{phase.q.subtitle}</p>
            <div className="chip-grid">
              {phase.q.options.map((o) => {
                const on = (answers[phase.q.key] || []).includes(o.value);
                return (
                  <button key={o.value} className={`chip-btn ${on ? 'sel' : ''}`} onClick={() => toggleMulti(phase.q.key, o.value, phase.q.single)}>
                    {o.label}
                  </button>
                );
              })}
            </div>
            <div className="row spread" style={{ marginTop: 20 }}>
              <button className="btn-ghost btn-sm" onClick={() => setI(i - 1)}>← Back</button>
              <button className="btn-primary" onClick={() => setI(i + 1)}>Continue</button>
            </div>
            <button className="onb-skip" onClick={() => setI(prefsIndex)}>Skip these questions</button>
          </div>
        )}

        {/* ---- Telegram bot ---- */}
        {phase.type === 'telegram' && (
          <div className="card">
            <div className="onb-step">Step {workNo} of {totalWork}</div>
            <h2 style={{ margin: '6px 0 4px', fontSize: 22 }}>Do you get tips on Telegram?</h2>
            <p className="muted" style={{ margin: '0 0 14px', fontSize: 14 }}>
              Forward a tip or a bet slip to the Betbooks bot and the bet is added for you.
            </p>
            <div className="lp-tg-chat onb-tg-chat" aria-hidden="true">
              <div className="lp-tg-msg lp-tg-in"><small>Forwarded tip</small>Arsenal to beat Spurs @ 1.95. 1pt.</div>
              <div className="lp-tg-msg lp-tg-bot"><b>✅ Added to Betbooks</b><br />Arsenal to win · 1.95 · 1pt<span className="lp-tg-undo">Undo</span></div>
            </div>
            <div className="chip-grid" style={{ marginTop: 16 }}>
              <button className={`chip-btn ${wantsTelegram ? 'sel' : ''}`} onClick={() => setTg('yes')}>Yes, I do</button>
              <button className={`chip-btn ${tg === 'no' ? 'sel' : ''}`} onClick={() => setTg('no')}>Not really</button>
            </div>
            <p className="muted" style={{ margin: '12px 0 0', fontSize: 12.5 }}>5 free tip reads a month, unlimited on Pro. You can set it up any time from the menu.</p>
            <div className="row spread" style={{ marginTop: 20 }}>
              <button className="btn-ghost btn-sm" onClick={() => setI(i - 1)}>← Back</button>
              <button className="btn-primary" onClick={() => setI(i + 1)}>Continue</button>
            </div>
          </div>
        )}

        {/* ---- Quick preferences ---- */}
        {phase.type === 'prefs' && (
          <div className="card">
            <div className="onb-step">Step {workNo} of {totalWork}</div>
            <h2 style={{ margin: '6px 0 4px', fontSize: 22 }}>Quick preferences</h2>
            <p className="muted" style={{ margin: '0 0 16px', fontSize: 14 }}>You can change these any time in settings.</p>
            <div className="grid-2 onb-prefs">
              <div className="field">
                <label htmlFor="onb-currency">Currency</label>
                <select id="onb-currency" value={prefs.currency} onChange={(e) => setPrefs({ ...prefs, currency: e.target.value })}>
                  {['GBP', 'USD', 'EUR', 'AUD', 'CAD'].map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="onb-odds">Odds format</label>
                <select id="onb-odds" value={prefs.oddsFormat} onChange={(e) => setPrefs({ ...prefs, oddsFormat: e.target.value })}>
                  <option value="decimal">Decimal (2.50)</option>
                  <option value="fractional">Fractional (6/4)</option>
                  <option value="american">American (+150)</option>
                </select>
              </div>
            </div>
            <div className="row spread" style={{ marginTop: 20 }}>
              <button className="btn-ghost btn-sm" onClick={() => setI(i - 1)}>← Back</button>
              <button className="btn-primary" onClick={() => setI(i + 1)}>Continue</button>
            </div>
          </div>
        )}

        {/* ---- One last thing: bankroll setup ---- */}
        {phase.type === 'setup' && (
          <div className="card">
            <div className="onb-step">Step {workNo} of {totalWork}</div>
            <h2 style={{ margin: '6px 0 4px', fontSize: 22 }}>One last thing — set up your tracker</h2>
            <p className="muted" style={{ margin: '0 0 16px', fontSize: 14 }}>
              Your bankroll powers your growth and staking stats. You can skip and add it later.
            </p>
            <div className="grid-2 onb-prefs">
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label htmlFor="onb-tracker-name">Tracker name <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></label>
                <input id="onb-tracker-name" value={prefs.trackerName} placeholder="e.g. My bets, Football tips" maxLength={60} onChange={(e) => setPrefs({ ...prefs, trackerName: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="onb-bankroll">Starting bankroll <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></label>
                <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                  <span className="muted" style={{ fontWeight: 700 }}>{currencySymbol(prefs.currency)}</span>
                  <input id="onb-bankroll" type="number" min="0" step="0.01" value={prefs.bankroll} placeholder="e.g. 500" onChange={(e) => setPrefs({ ...prefs, bankroll: e.target.value })} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="onb-unit">Unit size <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></label>
                <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                  <span className="muted" style={{ fontWeight: 700 }}>{currencySymbol(prefs.currency)}</span>
                  <input id="onb-unit" type="number" min="0.01" step="0.01" value={prefs.unitSize} placeholder="e.g. 10" onChange={(e) => setPrefs({ ...prefs, unitSize: e.target.value })} />
                </div>
              </div>
              <div className="muted" style={{ gridColumn: '1 / -1', fontSize: 11.5, marginTop: -4 }}>
                Unit size is what 1 unit is worth — leave blank if you don’t stake in units.
              </div>
            </div>
            <div className="row spread" style={{ marginTop: 20 }}>
              <button className="btn-ghost btn-sm" onClick={() => setI(i - 1)}>← Back</button>
              <button className="btn-primary" onClick={() => setI(i + 1)}>Continue</button>
            </div>
          </div>
        )}

        {/* ---- Done: nudge the first bet ---- */}
        {phase.type === 'done' && (
          <div className="card onb-done">
            <div className="onb-done-ic"><Icon name="check" size={30} /></div>
            <h2>You’re all set{firstName ? `, ${firstName}` : ''}!</h2>
            <p className="muted onb-lead">
              Add your first bet to see your numbers come to life. Snap a photo of a slip or add one by hand — it only takes a moment.
            </p>
            {wantsTelegram && user?.isGuest && (
              <p className="muted onb-lead" style={{ marginTop: -4 }}>
                The Telegram bot needs a free account. Create one when you save your first bet and we’ll show you how to connect it.
              </p>
            )}
            {plan.notes.length > 0 && (
              <div className="onb-plan">
                <strong>We’ve set Betbooks up for you</strong>
                <ul>{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul>
                <span className="muted">You can change any of this later in the app.</span>
              </div>
            )}
            {wantsTelegram && !user?.isGuest ? (
              <>
                <button className="btn-primary" style={{ width: '100%' }} onClick={() => complete('telegram')} disabled={saving}>
                  {saving ? 'Setting up…' : 'Connect Telegram'}
                </button>
                <button className="btn-ghost" style={{ width: '100%', marginTop: 10 }} onClick={() => complete(true)} disabled={saving}>
                  Add my first bet instead
                </button>
              </>
            ) : (
              <button className="btn-primary" style={{ width: '100%' }} onClick={() => complete(true)} disabled={saving}>
                {saving ? 'Setting up…' : 'Add my first bet'}
              </button>
            )}
            <button className="btn-ghost" style={{ width: '100%', marginTop: 10 }} onClick={() => complete(false)} disabled={saving}>
              I’ll explore first
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
