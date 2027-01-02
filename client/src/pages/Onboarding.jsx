import { useEffect, useState } from 'react';
import { track } from '../analytics.js';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { currencySymbol } from '../format.js';
import Logo from '../components/Logo.jsx';
import TipChat from '../components/TipChat.jsx';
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
    subtitle: 'Pick any that apply. We’ll suggest these first.',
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
  { title: 'Log a bet in seconds', body: 'Type it in, or snap a photo of the slip and we read it for you.' },
  { title: 'See your real numbers', body: 'Profit, ROI and win rate worked out for you, no spreadsheets.' },
  { title: 'Built around how you bet', body: 'Your sports, your stats, your dashboard.' },
];

// One answer: a full-width row with a tick when it's picked.
const Choice = ({ on, children, ...rest }) => (
  <button type="button" className={`ob-opt${on ? ' on' : ''}`} aria-pressed={on} {...rest}>
    {children}<Icon name="check" size={18} />
  </button>
);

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
  useEffect(() => { window.scrollTo(0, 0); }, [i]); // each step starts at the top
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

  const next = () => setI(i + 1);
  const toTelegram = wantsTelegram && !user?.isGuest;

  return (
    <div className="ob-wrap">
      <div className="ob">
        <header className="ob-top">
          {workNo > 0
            ? <button type="button" className="ob-back" onClick={() => setI(i - 1)} aria-label="Back"><Icon name="chevron" size={20} /></button>
            : <span />}
          <Logo />
          {phase.type === 'question'
            ? <button type="button" className="ob-skip" onClick={() => setI(prefsIndex)}>Skip</button>
            : <span />}
        </header>
        {workNo > 0 && (
          <div className="ob-bar" role="progressbar" aria-label={`Step ${workNo} of ${totalWork}`} aria-valuemin={0} aria-valuemax={totalWork} aria-valuenow={workNo}>
            <i style={{ transform: `scaleX(${workNo / totalWork})` }} />
          </div>
        )}

        <main className="ob-body" key={i}>
          {phase.type === 'welcome' && (
            <>
              <h1>Welcome{firstName ? `, ${firstName}` : ''}</h1>
              <p className="ob-sub">Let’s set Betbooks up around how you bet. It takes about a minute.</p>
              <ul className="ob-list">
                {WELCOME_POINTS.map((p) => <li key={p.title}><strong>{p.title}</strong><span>{p.body}</span></li>)}
              </ul>
            </>
          )}

          {phase.type === 'question' && (
            <>
              <h1>{phase.q.title}</h1>
              <p className="ob-sub">{phase.q.subtitle}</p>
              <div className={`ob-opts${phase.q.options.length > 5 ? ' two' : ''}`}>
                {phase.q.options.map((o) => (
                  <Choice key={o.value} on={(answers[phase.q.key] || []).includes(o.value)} onClick={() => toggleMulti(phase.q.key, o.value, phase.q.single)}>{o.label}</Choice>
                ))}
              </div>
            </>
          )}

          {phase.type === 'telegram' && (
            <>
              <h1>Do you get tips on Telegram?</h1>
              <p className="ob-sub">Forward a tip or a bet slip to the Betbooks bot and the bet is added for you.</p>
              <div className="lp-tg-chat" aria-hidden="true"><TipChat /></div>
              <div className="ob-opts">
                <Choice on={wantsTelegram} onClick={() => setTg('yes')}>Yes, I do</Choice>
                <Choice on={tg === 'no'} onClick={() => setTg('no')}>Not really</Choice>
              </div>
              <p className="ob-hint">5 free tip reads a month, unlimited on Pro. You can set it up any time from the menu.</p>
            </>
          )}

          {phase.type === 'prefs' && (
            <>
              <h1>Currency and odds</h1>
              <p className="ob-sub">You can change these any time in your account.</p>
              <div className="field">
                <label htmlFor="onb-currency">Currency</label>
                <select id="onb-currency" value={prefs.currency} onChange={(e) => setPrefs({ ...prefs, currency: e.target.value })}>
                  {['GBP', 'USD', 'EUR', 'AUD', 'CAD'].map((c) => <option key={c} value={c}>{c} ({currencySymbol(c)})</option>)}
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
            </>
          )}

          {phase.type === 'setup' && (
            <>
              <h1>Set up your tracker</h1>
              <p className="ob-sub">All optional. Your bankroll powers your growth and staking stats, and you can add it later.</p>
              <div className="field">
                <label htmlFor="onb-tracker-name">Tracker name</label>
                <input id="onb-tracker-name" value={prefs.trackerName} placeholder="e.g. My bets, Football tips" maxLength={60} onChange={(e) => setPrefs({ ...prefs, trackerName: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="onb-bankroll">Starting bankroll ({currencySymbol(prefs.currency)})</label>
                <input id="onb-bankroll" type="number" inputMode="decimal" min="0" step="0.01" value={prefs.bankroll} placeholder="e.g. 500" onChange={(e) => setPrefs({ ...prefs, bankroll: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="onb-unit">What 1 unit is worth ({currencySymbol(prefs.currency)})</label>
                <input id="onb-unit" type="number" inputMode="decimal" min="0.01" step="0.01" value={prefs.unitSize} placeholder="e.g. 10" onChange={(e) => setPrefs({ ...prefs, unitSize: e.target.value })} />
                <p className="ob-hint">Leave this blank if you don’t stake in units.</p>
              </div>
            </>
          )}

          {phase.type === 'done' && (
            <>
              <h1>You’re all set{firstName ? `, ${firstName}` : ''}</h1>
              <p className="ob-sub">Add your first bet to start your record. Scan a slip or type it in.</p>
              {(plan.notes.length > 0 || (wantsTelegram && user?.isGuest)) && (
                <>
                  <h2>Set up for you</h2>
                  <ul className="ob-list ob-notes">
                    {plan.notes.map((n) => <li key={n}>{n}</li>)}
                    {wantsTelegram && user?.isGuest && <li>The Telegram bot needs a free account. Create one when you save your first bet and we’ll show you how to connect it.</li>}
                  </ul>
                  <p className="ob-hint">You can change any of this later in the app.</p>
                </>
              )}
            </>
          )}
        </main>

        <footer className="ob-foot">
          {phase.type === 'done' ? (
            <>
              <button type="button" className="btn-primary" onClick={() => complete(toTelegram ? 'telegram' : true)} disabled={saving}>
                {saving ? 'Setting up…' : toTelegram ? 'Connect Telegram' : 'Add my first bet'}
              </button>
              {toTelegram && <button type="button" className="btn-ghost" onClick={() => complete(true)} disabled={saving}>Add my first bet instead</button>}
              <button type="button" className="btn-ghost" onClick={() => complete(false)} disabled={saving}>I’ll explore first</button>
            </>
          ) : (
            <button type="button" className="btn-primary" onClick={next}>{phase.type === 'welcome' ? 'Get started' : 'Continue'}</button>
          )}
        </footer>
      </div>
    </div>
  );
}
