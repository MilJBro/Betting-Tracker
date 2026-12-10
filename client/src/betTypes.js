// Single, Double (2 selections from different events), Treble (3), Accumulator (4+), Bet builder (one event).
export const ACCA_TYPES = ['Double', 'Treble', 'Accumulator'];
export const isAccaType = (t) => ACCA_TYPES.includes(t);
export const multiTypeFor = (n) => (n === 2 ? 'Double' : n === 3 ? 'Treble' : 'Accumulator');
