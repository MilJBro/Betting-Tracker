import Icon from './Icon.jsx';

// What each plan includes, line by line. true = included, false = not, text = how much.
// Keep in step with PRO_FEATURES in server/src/lib/plan.js and the plan card in Account.
// Shared by the in-app Plans page and the landing page.
export const PLAN_ROWS = [
  ['Bets you can log', 'Unlimited', 'Unlimited'],
  ['Profit, ROI and win rate', true, true],
  ['Profit chart and bet history', true, true],
  ['Themes and your own home layout', true, true],
  ['Bet slip scans', '5 a month', 'Unlimited*'],
  ['Telegram tip reads', '5 a month', 'Unlimited*'],
  ['Trackers', '1', 'Multiple'],
  ['Profit by sport, bookmaker and tipster', false, true],
  ['Best win, worst loss and streaks', false, true],
  ['CSV import', false, true],
  ['Share page', 'With badge', 'No badge'],
];

const Cell = ({ v }) => (
  <td>
    {v === true ? <><Icon name="check" size={16} /><span className="sr-only">Included</span></>
      : v === false ? <><span aria-hidden="true">–</span><span className="sr-only">Not included</span></>
      : v}
  </td>
);

// The Pro price beside a line-by-line comparison with Free. The parent supplies the buttons
// (`proButton` / `freeButton`) so it works both in-app (upgrade) and on the landing page (sign up).
// `title` replaces the price (someone who is already on Pro); `current` marks their column.
export default function PlanCards({
  priceLabel = '', priceLabelAnnual = '', annualSave = '',
  interval = 'monthly', onInterval, freeButton, proButton, proFine, title, current,
}) {
  const annual = interval === 'annual';
  const price = annual ? priceLabelAnnual : priceLabel;
  const amount = price.split(' ')[0];
  return (
    <div className="card pl">
      <div className="pl-buy">
        {title || (
          <>
            <div className="lg-tabs" role="group" aria-label="Billing period">
              <button type="button" aria-pressed={!annual} className={annual ? '' : 'on'} onClick={() => onInterval?.('monthly')}>Monthly</button>
              <button type="button" aria-pressed={annual} className={annual ? 'on' : ''} onClick={() => onInterval?.('annual')}>Yearly{annualSave && <span>{annualSave}</span>}</button>
            </div>
            <div className="pl-price"><span>Pro</span><b>{amount || 'Coming soon'}</b>{amount && <span>{annual ? 'a year' : 'a month'}</span>}</div>
          </>
        )}
        {proFine && <p className="pl-fine">{proFine}</p>}
        {proButton}
        {freeButton}
      </div>
      <table className="pl-table">
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">What you get</span></th>
            <th scope="col">Free{current === 'free' && <i>Your plan</i>}</th>
            <th scope="col">Pro{current === 'pro' && <i>Your plan</i>}</th>
          </tr>
        </thead>
        <tbody>
          {PLAN_ROWS.map(([name, free, pro]) => <tr key={name}><th scope="row">{name}</th><Cell v={free} /><Cell v={pro} /></tr>)}
        </tbody>
      </table>
      <p className="pl-note">*Fair use applies</p>
    </div>
  );
}
