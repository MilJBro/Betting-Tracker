// In the installed app, moving between pages shouldn't build a history to swipe back through: the
// iPhone's edge swipe walks that history, which pulls you out of where you are into the page you were
// on before. So inside the installed app every page change REPLACES the current history entry instead
// of adding one, and the swipe has nowhere to go. In a normal browser tab nothing changes, so the
// Back button still works there.
import { isStandalone } from './pwa.js';

export function disableSwipeBack() {
  if (typeof window === 'undefined' || !isStandalone()) return;
  const h = window.history;
  if (h.__noBackStack) return;
  h.__noBackStack = true;
  const replace = h.replaceState.bind(h);
  h.pushState = (state, title, url) => replace(state, title, url);
}
