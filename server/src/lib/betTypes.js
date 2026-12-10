// The kinds of bet:
//   Single       one outcome in one event
//   Double       two selections from different events
//   Treble       three selections from different events
//   Accumulator  four or more selections from different events
//   Bet builder  several selections from the SAME event, priced together
// A multi-event bet's type follows from how many selections it has.
export const MULTI_TYPES = ['Double', 'Treble', 'Accumulator'];
export const isMultiEventType = (t) => MULTI_TYPES.includes(t);
export const multiTypeFor = (n) => (n === 2 ? 'Double' : n === 3 ? 'Treble' : 'Accumulator');
