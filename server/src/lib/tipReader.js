import { readBet } from '../routes/scan.js';
import { reconcile, looksLikeResult } from './tipParse.js';

// Below this the reader isn't sure what it saw, so a person looks before anything is added.
export const MIN_CONFIDENCE = 0.6;

// Read a tipster's post (text and/or screenshot) into the bets to offer. The one place this
// happens, so the Telegram bot and the owner's self-test run exactly the same steps:
//   1. the AI reads the post into a list of bets,
//   2. the text is used to check its unit sizes and prices (tipParse.js),
//   3. results, system bets and lay bets are set aside, not tracked.
export async function readTips({ images = [], text = '' }) {
  const out = await readBet({ images, text, many: true });
  const { bets: fixed, ambiguous } = reconcile(out.bets || [], text);
  const bets = [];
  const skipped = [];
  for (const b of fixed) {
    if (b.result) skipped.push({ reason: 'result', selection: b.selection });
    else if (b.unsupported) skipped.push({ reason: b.unsupported, selection: b.selection });
    else bets.push(b);
  }
  // Nothing to add and nothing flagged, but the post reads like a result: say so, rather than "no bet found".
  if (!bets.length && !skipped.length && looksLikeResult(text)) skipped.push({ reason: 'result', selection: '' });
  const confidence = out.confidence;
  const unsure = ambiguous || (confidence != null && confidence < MIN_CONFIDENCE);
  return { bets, skipped, confidence, unsure, ambiguous };
}
