// Single, Double (2 selections from different events), Treble (3), Accumulator (4+), Bet builder (one event).
export const ACCA_TYPES = ['Double', 'Treble', 'Accumulator'];
export const isAccaType = (t) => ACCA_TYPES.includes(t);
export const multiTypeFor = (n) => (n === 2 ? 'Double' : n === 3 ? 'Treble' : 'Accumulator');

// A short line for a list row: one pick as it is, or the first pick and how many more a builder / accumulator has.
// The full picks are one tap away in the bet's details.
export function briefSelection(bet) {
  const legs = Array.isArray(bet?.legs) ? bet.legs.filter((l) => l && String(l.selection || '').trim()) : [];
  if (legs.length >= 2) return `${String(legs[0].selection).trim()} + ${legs.length - 1} more`;
  return bet?.selection || '';
}
