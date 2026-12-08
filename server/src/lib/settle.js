// What to store as a bet's return when it is settled to a given status. This mirrors the
// app's quick-settle (client/src/settle.js) so a bet settled from Telegram ends up with
// exactly the figures it would get from tapping Won in the app: each-way pays the Win part
// plus the Place part, and a winnings boost lifts the profit only, never the stake.
const round2 = (n) => Math.round(n * 100) / 100;

function ewFraction(frac) {
  const [a, b] = String(frac || '1/5').split('/').map(Number);
  return b > 0 ? a / b : 0.2;
}

export function settlePayout(bet, status) {
  const stake = Number(bet.stake) || 0;
  const odds = Number(bet.odds) || 0;
  const boost = Number(bet.boost) || 0;
  const withBoost = (ret) => (ret > stake ? stake + (ret - stake) * (1 + boost) : ret);
  if (status === 'lost') return 0;
  if (status === 'void') return stake;
  if (bet.each_way) {
    const perPart = stake / 2;
    const placeReturn = perPart * (1 + (odds - 1) * ewFraction(bet.ew_fraction));
    const winReturn = perPart * odds;
    if (status === 'placed') return round2(withBoost(placeReturn));
    if (status === 'won') return round2(withBoost(winReturn + placeReturn));
  }
  if (status === 'won') return round2(withBoost(stake * odds));
  if (status === 'placed') return round2(stake);
  return null;
}
