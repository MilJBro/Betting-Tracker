import { useState } from 'react';
import { Link, useParams, Navigate } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import Icon from '../components/Icon.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import MembersOnly from '../components/MembersOnly.jsx';
import { useSeo } from '../useSeo.js';
import { parseAnyOdds, allFormats, singleBet, eachWay, accumulator, hedge } from '../calc.js';

// Free betting calculators, for people with an account (visitors and guests see a sign-up gate instead).
// Everything runs in the browser and nothing is sent anywhere.

const gbp = (n) => (n == null ? '–' : `${n < 0 ? '-' : ''}£${Math.abs(n).toFixed(2)}`);
const tone = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
const num = (s) => { const n = parseFloat(String(s).replace(/[£,\s]/g, '')); return Number.isFinite(n) ? n : 0; };

function Field({ label, children, hint }) {
  return (
    <label className="calc-field">
      <span className="calc-label">{label}</span>
      {children}
      {hint ? <span className="calc-hint">{hint}</span> : null}
    </label>
  );
}

function MoneyIn({ label, value, onChange, hint }) {
  return (
    <Field label={label} hint={hint}>
      <span className="calc-money"><i>£</i><input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} /></span>
    </Field>
  );
}

function OddsIn({ label, value, onChange }) {
  const d = parseAnyOdds(value);
  const f = allFormats(d);
  return (
    <Field label={label} hint={value === '' ? 'e.g. 5/2, 3.5 or +250' : f ? `${f.decimal} · ${f.fractional} · ${f.american}` : 'Not recognised. Try 5/2, 3.5 or +250'}>
      <input inputMode="text" autoCapitalize="off" autoCorrect="off" spellCheck="false" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={value !== '' && !d} />
    </Field>
  );
}

function PctIn({ label, value, onChange, hint }) {
  return (
    <Field label={label} hint={hint}>
      <span className="calc-money"><input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} /><i>%</i></span>
    </Field>
  );
}

function Rows({ rows }) {
  return (
    <div className="calc-out">
      {rows.map(([k, v, cls, big]) => (
        <div key={k} className={'calc-row' + (big ? ' calc-big' : '')}><span>{k}</span><b className={cls || ''}>{v}</b></div>
      ))}
    </div>
  );
}

const Empty = ({ children = 'Fill in the boxes to see the result.' }) => <div className="calc-empty">{children}</div>;

// ---------------------------------------------------------------- the calculators
function OddsConverter() {
  const [v, setV] = useState('5/2');
  const d = parseAnyOdds(v);
  const f = allFormats(d);
  return (
    <>
      <OddsIn label="Odds" value={v} onChange={setV} />
      {f ? <Rows rows={[['Decimal', f.decimal, '', true], ['Fractional', f.fractional], ['American', f.american], ['Implied chance', `${f.implied}%`]]} /> : <Empty />}
    </>
  );
}

function BetReturns() {
  const [stake, setStake] = useState('10');
  const [odds, setOdds] = useState('5/2');
  const [boost, setBoost] = useState('');
  const [free, setFree] = useState(false);
  const r = singleBet({ stake: num(stake), odds: parseAnyOdds(odds), boost: num(boost) / 100, freeBet: free });
  return (
    <>
      <MoneyIn label="Stake" value={stake} onChange={setStake} />
      <OddsIn label="Odds" value={odds} onChange={setOdds} />
      <PctIn label="Winnings boost (optional)" value={boost} onChange={setBoost} hint="A 30% boost adds 30% to your winnings, not your stake." />
      <label className="calc-check"><input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} /> This is a free bet (the stake isn’t returned)</label>
      {r ? <Rows rows={[['Total return if it wins', gbp(r.return), '', true], ['Profit', gbp(r.profit), 'pos'], ['Cost to you', gbp(r.cost)]]} /> : <Empty />}
    </>
  );
}

function EachWay() {
  const [stake, setStake] = useState('10');
  const [odds, setOdds] = useState('8/1');
  const [frac, setFrac] = useState('1/5');
  const [boost, setBoost] = useState('');
  const r = eachWay({ stake: num(stake), odds: parseAnyOdds(odds), fraction: frac, boost: num(boost) / 100 });
  return (
    <>
      <MoneyIn label="Stake per part" value={stake} onChange={setStake} hint="An each-way bet is two bets of this size: one to win, one to place." />
      <OddsIn label="Odds" value={odds} onChange={setOdds} />
      <Field label="Place terms">
        <select value={frac} onChange={(e) => setFrac(e.target.value)}>
          {['1/2', '1/3', '1/4', '1/5', '1/6'].map((x) => <option key={x} value={x}>{x} the odds</option>)}
        </select>
      </Field>
      <PctIn label="Winnings boost (optional)" value={boost} onChange={setBoost} />
      {r ? (
        <Rows rows={[
          ['Total stake', gbp(r.outlay)],
          ['If it wins: return', gbp(r.win), '', true], ['Profit', gbp(r.winProfit), tone(r.winProfit)],
          ['If it only places: return', gbp(r.place)], ['Profit', gbp(r.placeProfit), tone(r.placeProfit)],
          ['If it loses', gbp(r.loseProfit), 'neg'],
        ]} />
      ) : <Empty />}
    </>
  );
}

function Accumulator() {
  const [legs, setLegs] = useState([{ odds: '2/1', result: 'win' }, { odds: '6/4', result: 'win' }, { odds: '11/10', result: 'win' }]);
  const [stake, setStake] = useState('10');
  const [boost, setBoost] = useState('');
  const set = (i, patch) => setLegs((a) => a.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const parsed = legs.map((l) => ({ odds: parseAnyOdds(l.odds), result: l.result }));
  const r = accumulator({ legs: parsed, stake: num(stake), boost: num(boost) / 100 });
  const settled = legs.some((l) => l.result !== 'win');
  return (
    <>
      <div className="calc-legs">
        {legs.map((l, i) => {
          const d = parseAnyOdds(l.odds);
          const isDec = /^\d+(\.\d+)?$/.test(l.odds.trim());
          return (
            <div key={i} className="calc-leg">
              <span className="calc-n">{i + 1}</span>
              <span className="calc-legodds">
                <input inputMode="text" autoCapitalize="off" autoCorrect="off" spellCheck="false" placeholder="Odds, e.g. 5/2"
                  aria-label={`Selection ${i + 1} odds`} aria-invalid={l.odds !== '' && !d}
                  value={l.odds} onChange={(e) => set(i, { odds: e.target.value })} />
                {d > 1 && !isDec && <em>{d.toFixed(2)}</em>}
              </span>
              <select className={'calc-res calc-res-' + l.result} value={l.result} aria-label={`Selection ${i + 1} result`} onChange={(e) => set(i, { result: e.target.value })}>
                <option value="win">Win</option><option value="void">Void</option><option value="lose">Lose</option>
              </select>
              <button type="button" className="calc-x" style={legs.length > 2 ? undefined : { visibility: 'hidden' }} tabIndex={legs.length > 2 ? 0 : -1}
                onClick={() => setLegs((a) => a.filter((_, j) => j !== i))} aria-label={`Remove selection ${i + 1}`}>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
          );
        })}
      </div>
      {legs.length < 12 && <button type="button" className="btn-ghost btn-sm" onClick={() => setLegs((a) => [...a, { odds: '', result: 'win' }])}>+ Add a selection</button>}
      <MoneyIn label="Stake" value={stake} onChange={setStake} />
      <PctIn label="Winnings boost (optional)" value={boost} onChange={setBoost} />
      {r ? (
        <Rows rows={[
          [`Combined odds (${r.legs} selections)`, r.combined.toFixed(2), '', true],
          ['Return if every selection wins', gbp(r.returnIfAllWin)], ['Profit', gbp(r.profitIfAllWin), 'pos'],
          ...(settled ? [['With your results: return', gbp(r.current.return)], ['Profit', gbp(r.current.profit), tone(r.current.profit)]] : []),
        ]} />
      ) : <Empty>Add at least two selections with odds, and a stake.</Empty>}
    </>
  );
}

function Hedge() {
  const [mode, setMode] = useState('back');
  const [stake, setStake] = useState('10');
  const [bo, setBo] = useState('10/1');
  const [oo, setOo] = useState('2.0');
  const [com, setCom] = useState('2');
  const r = hedge({ backStake: num(stake), backOdds: parseAnyOdds(bo), otherOdds: parseAnyOdds(oo), mode, commission: num(com) / 100 });
  return (
    <>
      <div className="seg-group" role="tablist">
        <button type="button" className={'seg' + (mode === 'back' ? ' on' : '')} onClick={() => setMode('back')}>Bet the other side</button>
        <button type="button" className={'seg' + (mode === 'lay' ? ' on' : '')} onClick={() => setMode('lay')}>Lay on an exchange</button>
      </div>
      <MoneyIn label="Your original stake" value={stake} onChange={setStake} />
      <OddsIn label="Your original odds" value={bo} onChange={setBo} />
      <OddsIn label={mode === 'lay' ? 'Current lay odds' : 'Current odds on the other outcome'} value={oo} onChange={setOo} />
      {mode === 'lay' && <PctIn label="Exchange commission" value={com} onChange={setCom} />}
      {r ? (
        <Rows rows={[
          [mode === 'lay' ? 'Lay stake' : 'Stake on the other side', gbp(r.hedgeStake), '', true],
          ...(mode === 'lay' ? [['Your liability', gbp(r.liability)]] : [['Total you’ve staked', gbp(r.totalOutlay)]]),
          ['Profit whichever way it goes', gbp(r.profitEither), tone(r.profitEither)],
          ['If your first bet wins', gbp(r.ifBackWins), tone(r.ifBackWins)],
          ['If the other side wins', gbp(r.ifOtherWins), tone(r.ifOtherWins)],
        ]} />
      ) : <Empty />}
    </>
  );
}

// ---------------------------------------------------------------- the list
export const CALCULATORS = [
  {
    slug: 'odds-converter', icon: 'sliders', name: 'Odds converter', Comp: OddsConverter,
    seo: ['Odds converter: fractional, decimal and American | Betbooks', 'Free odds converter. Turn fractional odds like 5/2 into decimal or American odds and see the implied chance, instantly.'],
    blurb: 'Fractional, decimal and American odds, plus the implied chance.',
    how: ['Type odds in any style: 5/2, 3.5, +250 or evens. You get every format back, plus the chance the odds imply.', 'Decimal odds include your stake. 3.5 pays £3.50 back for every £1, which is £2.50 profit and your £1 returned. The implied chance is 1 divided by the decimal odds, so 3.5 is about 28.6%.'],
  },
  {
    slug: 'bet-calculator', icon: 'coins', name: 'Bet returns calculator', Comp: BetReturns,
    seo: ['Bet calculator: returns, profit and free bets | Betbooks', 'Free single bet calculator. Work out your return and profit from any stake and odds, with winnings boosts and free bets.'],
    blurb: 'Returns and profit on a single bet, with boosts and free bets.',
    how: ['Enter your stake and odds to see what a winning bet returns. Add a winnings boost to see the extra profit. A boost raises your winnings only, never your stake.', 'A free bet never returns its stake, so a £10 free bet at 3.0 returns £20, not £30.'],
  },
  {
    slug: 'each-way-calculator', icon: 'ticket', name: 'Each-way calculator', Comp: EachWay,
    seo: ['Each-way bet calculator | Betbooks', 'Free each-way calculator. Enter your stake, odds and the place terms to see exactly what you get if your horse wins, places or loses.'],
    blurb: 'What an each-way bet pays if it wins, places or loses.',
    how: ['An each-way bet is two bets: one on the horse to win and one on it to place. The total cost is double the stake you enter.', 'The place part pays at a fraction of the odds, such as 1/5 for a handicap with enough runners. If the horse wins you collect both parts. If it only places you collect the place part, which may not cover the cost of both bets. Check the exact terms with your bookmaker, because they change with the number of runners.'],
  },
  {
    slug: 'accumulator-calculator', icon: 'layers', name: 'Accumulator calculator', Comp: Accumulator,
    seo: ['Accumulator calculator: odds and returns | Betbooks', 'Free accumulator calculator. Combine up to 12 selections, add a boost, and see your combined odds and return, including void and lost legs.'],
    blurb: 'Combined odds and returns, with void and losing selections.',
    how: ['An accumulator multiplies the odds of every selection together, and every selection has to win. That is why the returns are large and the chances small.', 'If a selection is void, it is usually treated as odds of 1.0 and the rest of the bet carries on. One losing selection loses the whole bet.'],
  },
  {
    slug: 'hedge-calculator', icon: 'target', name: 'Hedge calculator', Comp: Hedge,
    seo: ['Hedge bet calculator | Betbooks', 'Free hedge calculator. Lock in a profit after your bet is going well by betting the other side or laying on an exchange.'],
    blurb: 'Lock in the same result whichever way it goes.',
    how: ['If your first bet looks good, you can bet on the other outcome to make the result the same either way. The calculator shows how much to stake.', 'On an exchange you lay the outcome instead, and the exchange takes commission from your winnings. Hedging gives up some potential profit in exchange for certainty, so it is a choice and not always the right one.'],
  },
];

// Signed in: sits inside the app (header, bottom bar) like any other screen. Signed out: a simple public page.
function PageShell({ children }) {
  const { user } = useAuth();
  if (user) return <div className="main calc-app">{children}</div>;
  return (
    <div className="legal-wrap">
      <div className="legal calc-page">
        <div className="row spread" style={{ marginBottom: 20 }}>
          <Link to="/" className="brand" style={{ fontSize: 20, textDecoration: 'none', color: 'var(--text)' }}><Logo /></Link>
          <Link to="/" className="btn-ghost btn-sm">← Back</Link>
        </div>
        {children}
        <div className="legal-foot muted">
          <Link to="/">Home</Link> · <Link to="/blog">Guides</Link> · <Link to="/terms">Terms</Link> · <Link to="/privacy">Privacy</Link>
          <p style={{ marginTop: 10 }}>18+ only. Calculators are a guide and not betting advice. Please gamble responsibly: <a href="https://www.begambleaware.org/" target="_blank" rel="noopener noreferrer">BeGambleAware.org</a></p>
        </div>
      </div>
    </div>
  );
}

function Promo() {
  const { user } = useAuth();
  if (user) return null; // already a member, no need to sell it to them
  return (
    <div className="card calc-promo">
      <h2>Keep track of every bet</h2>
      <p>Betbooks logs your bets, works out your profit, ROI and win rate, and shows where you win and lose. It’s free to start.</p>
      <Link to="/" className="btn-primary">Start tracking free</Link>
    </div>
  );
}

const GATE = { what: 'calculators', blurb: 'Each-way, accumulator, hedge, odds converter and bet returns.', icon: 'sliders' };

export function CalculatorsIndex() {
  const { user } = useAuth();
  if (!user || user.isGuest) return <MembersOnly {...GATE} />;
  return <CalculatorsList />;
}

function CalculatorsList() {
  useSeo('Betting calculators | Betbooks', 'Betting calculators: odds converter, bet returns, each-way, accumulator and hedge. Everything stays in your browser.');
  return (
    <PageShell>
      <div className="page-head calc-head">
        <div>
          <h1>Calculators</h1>
          <p>Quick tools for working out returns and odds. Everything runs on your device.</p>
        </div>
      </div>
      <div className="card calc-list">
        {CALCULATORS.map((c) => (
          <Link key={c.slug} to={`/calculators/${c.slug}`} className="calc-item">
            <span className="di-ic"><Icon name={c.icon} size={18} /></span>
            <span className="di-main"><span className="di-name">{c.name}</span><span className="di-sub">{c.blurb}</span></span>
            <Icon name="chevron" size={16} className="sm-chev" />
          </Link>
        ))}
      </div>
      <Promo />
    </PageShell>
  );
}

export function CalculatorPage() {
  const { user } = useAuth();
  if (!user || user.isGuest) return <MembersOnly {...GATE} />;
  return <CalculatorView />;
}

function CalculatorView() {
  const { slug } = useParams();
  const { user } = useAuth();
  const calc = CALCULATORS.find((c) => c.slug === slug);
  useSeo(calc?.seo[0], calc?.seo[1]);
  if (!calc) return <Navigate to="/calculators" replace />;
  const { Comp } = calc;
  return (
    <PageShell>
      <Link to="/calculators" className="calc-back"><Icon name="chevron" size={16} className="calc-back-ic" /> Calculators</Link>
      <div className="page-head calc-head"><h1>{calc.name}</h1></div>
      <div className="card calc-card"><Comp key={calc.slug} /></div>
      <h2 className="calc-h2">How it works</h2>
      {calc.how.map((t, i) => <p key={i} className="calc-p">{t}</p>)}
      <Promo />
      {user && <Link to="/calculators" className="btn-ghost calc-backbtn"><Icon name="chevron" size={16} className="calc-back-ic" /> Back to calculators</Link>}
      {!user && (
        <>
          <h2 className="calc-h2">More calculators</h2>
          <div className="calc-more">
            {CALCULATORS.filter((c) => c.slug !== slug).map((c) => <Link key={c.slug} to={`/calculators/${c.slug}`}>{c.name}</Link>)}
          </div>
        </>
      )}
    </PageShell>
  );
}
