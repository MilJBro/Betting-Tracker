import { readBet } from '../routes/scan.js';
import { reconcile, looksLikeResult, unitTokens, readRaceCard } from './tipParse.js';

// Below this the reader isn't sure what it saw, so a person looks before anything is added.
export const MIN_CONFIDENCE = 0.6;

// A post with several pictures (a Telegram album) is several slips, one bet each, in the order sent:
// the first picture is the first bet, the second the second, and so on. Each picture is read on its own,
// so one slip's selections can never be mixed up with another's, and the unit sizes in the caption
// ("1u", "0.25u", "0.1u") then line up with the bets in that same order.
// The sender's caption and the text read out of the picture are often the same words (a screenshot of a
// post that was also pasted): use them once, so unit sizes aren't counted twice.
function mergeText(caption, fromImage) {
  const a = String(caption || '').trim(), b = String(fromImage || '').trim();
  if (!a) return b;
  if (!b) return a;
  const na = a.toLowerCase().replace(/\s+/g, ' '), nb = b.toLowerCase().replace(/\s+/g, ' ');
  if (nb.includes(na)) return b;
  if (na.includes(nb)) return a;
  return `${a}\n${b}`;
}

async function readAlbum(images, source) {
  const list = images.slice(0, 6);
  const results = await Promise.allSettled(list.map((im) => readBet({ images: [im], text: '', many: true, oneSlip: true, source })));
  const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (!ok.length) throw results[0].reason;
  const bets = ok.flatMap((r) => r.bets || []);
  const confs = ok.map((r) => r.confidence).filter((c) => c != null);
  // If a picture couldn't be read, the bets no longer line up with the picture order: a person checks.
  const confidence = results.length > ok.length ? 0.3 : (confs.length ? Math.min(...confs) : null);
  return { bets, confidence, currency: null, postText: ok.map((r) => r.postText).filter(Boolean).join('\n') };
}

// Read a tipster's post (text and/or screenshot) into the bets to offer. The one place this
// happens, so the Telegram bot and the owner's self-test run exactly the same steps:
//   1. the AI reads the post into a list of bets,
//   2. the text is used to check its unit sizes and prices (tipParse.js),
//   3. results, system bets and lay bets are set aside, not tracked.
export async function readTips({ images = [], text = '', source = 'telegram' }) {
  const out = images.length > 1 ? await readAlbum(images, source) : await readBet({ images, text, many: true, unitCount: unitTokens(text).length, source });
  // A racing card in the text (one runner per line, with a time and a price) is read straight from the text:
  // the AI sometimes calls a list with no stakes "not a bet", merges runners, or gets a fraction wrong. If the
  // whole post is a card, the lines are the answer. Otherwise they only fill in when the AI found none or the
  // wrong number.
  // A screenshot of someone's post (X, Instagram...) has its text inside the picture: the AI transcribes it, and
  // from here it is treated like a caption, so every text cross-check below works on screenshots too.
  const full = mergeText(text, out.postText);
  let found = out.bets || [];
  const card = images.length === 0 || out.postText ? readRaceCard(images.length === 0 ? text : out.postText) : { bets: [], pure: false };
  if (card.pure || (card.bets.length >= 1 && (found.length === 0 || (card.bets.length >= 2 && found.length !== card.bets.length)))) found = card.bets;
  const { bets: fixed, ambiguous, oddsOrder } = reconcile(found, full, { textOnly: images.length === 0 });
  const bets = [];
  const skipped = [];
  for (const b of fixed) {
    if (b.result) skipped.push({ reason: 'result', selection: b.selection });
    else if (b.unsupported) skipped.push({ reason: b.unsupported, selection: b.selection });
    else bets.push(b);
  }
  // Nothing to add and nothing flagged, but the post reads like a result: say so, rather than "no bet found".
  if (!bets.length && !skipped.length && looksLikeResult(full)) skipped.push({ reason: 'result', selection: '' });
  const confidence = out.confidence;
  const unsure = ambiguous || oddsOrder || (confidence != null && confidence < MIN_CONFIDENCE);
  return { bets, skipped, confidence, unsure, ambiguous, oddsOrder };
}
