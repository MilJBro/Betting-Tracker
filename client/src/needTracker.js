// With no tracker (you deleted them all) there's nowhere to put a bet. Anything that tries to add one
// calls this instead: it asks the menu to open on "New tracker".
export const NEED_TRACKER_MSG = 'Create a tracker first, then you can add bets.';
export function promptNewTracker() {
  window.dispatchEvent(new Event('bt-new-tracker'));
}
