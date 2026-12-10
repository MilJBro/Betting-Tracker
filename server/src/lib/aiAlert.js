// Tells the owner by email when the AI account runs out of credit, because from then on scanning bet
// slips and reading Telegram tips quietly stop working for everyone. Sent at most once every 12 hours
// (a failing read would otherwise send one per attempt), to every address in ADMIN_EMAILS.
import { db } from './db.js';
import { config } from './config.js';
import { sendMail, emailLayout, emailEnabled } from './mailer.js';

const SENT_GAP_MS = 12 * 3600_000;
const TRY_GAP_MS = 10 * 60_000;

const getKv = (k) => Number(db.prepare('SELECT value FROM app_kv WHERE key = ?').get(k)?.value) || 0;
const setKv = (k, v) => db.prepare('INSERT OR REPLACE INTO app_kv (key, value) VALUES (?, ?)').run(k, String(v));

// Replaceable in tests so nothing real is ever sent.
let mailer = sendMail;
export const setAlertMailer = (fn) => { mailer = fn; };

// Does this error from the AI provider mean "no credit left"?
export const isOutOfCredit = (err) =>
  err?.status === 402 || (err?.status === 400 && /credit|balance|billing/i.test(err?.message || ''));

export async function notifyOutOfCredit(now = Date.now(), { emailOn = emailEnabled } = {}) {
  try {
    if (now - getKv('ai_credit_alert_sent') < SENT_GAP_MS) return false;
    if (now - getKv('ai_credit_alert_try') < TRY_GAP_MS) return false;
    setKv('ai_credit_alert_try', now);
    const to = config.adminEmails;
    if (!to.length) { console.error('[ai] The AI account is out of credit (no ADMIN_EMAILS set, so no email was sent).'); return false; }
    const url = 'https://console.anthropic.com/settings/billing';
    const text = `The AI account behind Betbooks has run out of credit.\n\nUntil it's topped up, Scan a bet and the Telegram bot can't read slips or tips, and users see "Bet scanning is unavailable".\n\nTop it up here: ${url}\n(Anthropic Console → Billing. Turning on auto-reload there stops this happening again.)\n\nYou'll get at most one of these emails every 12 hours.`;
    const html = emailLayout({
      preheader: 'Scanning and the Telegram bot have stopped until you top up.',
      heading: 'The AI account is out of credit',
      bodyHtml: `<p style="margin:0 0 12px;">Scan a bet and the Telegram bot can’t read slips or tips right now, and users are seeing “Bet scanning is unavailable”.</p>
        <p style="margin:0;">Top up the balance in the Anthropic Console (Billing). Turning on <b>auto-reload</b> there stops this happening again.</p>`,
      button: { label: 'Open Anthropic billing', url },
      footerNote: 'You’ll get at most one of these every 12 hours.',
    });
    let delivered = false;
    for (const addr of to) {
      const r = await mailer({ to: addr, subject: 'Betbooks: the AI account is out of credit', text, html });
      delivered = delivered || r?.delivered;
    }
    // Delivered (or email isn't set up here at all, where retrying would only spam the log): don't repeat for 12 hours.
    if (delivered || !emailOn) setKv('ai_credit_alert_sent', now);
    return delivered;
  } catch (e) {
    console.error('[ai] out-of-credit alert failed:', e.message);
    return false;
  }
}
