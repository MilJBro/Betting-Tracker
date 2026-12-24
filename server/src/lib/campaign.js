import { createHmac, timingSafeEqual } from 'node:crypto';
import { db } from './db.js';
import { config } from './config.js';
import { sendMail, emailLayout } from './mailer.js';

// ---- Unsubscribe links -------------------------------------------------------
// Every tips/reminder email carries a link that switches these emails off for
// that person in one click, with no sign-in. The link is signed so it can't be
// guessed or forged for someone else.
const sign = (userId) => createHmac('sha256', config.jwtSecret).update(`unsub:${userId}`).digest('hex').slice(0, 32);

export function unsubscribeUrl(userId) {
  return `${config.appUrl}/api/unsubscribe?u=${encodeURIComponent(userId)}&t=${sign(userId)}`;
}

export function verifyUnsubscribe(userId, token) {
  if (typeof userId !== 'string' || typeof token !== 'string') return false;
  const want = Buffer.from(sign(userId));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}

// ---- The email ------------------------------------------------------------------
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function firstName(username) {
  const n = String(username || '').trim();
  return n ? n.split(/[\s._-]+/)[0] : 'there';
}

// message: plain text, blank line between paragraphs, {{name}} is replaced per person.
export function campaignEmail({ user, subject, message }) {
  const url = unsubscribeUrl(user.id);
  const personal = String(message).replace(/\{\{\s*name\s*\}\}/gi, firstName(user.username));
  const paras = personal.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const text = [
    ...paras.map((p) => p),
    '',
    `Open Betbooks: ${config.appUrl}`,
    "Already on your home screen? Open it from there. Links in emails open in your browser.",
    '',
    '18+ only. Please gamble responsibly: begambleaware.org',
    `You're getting this because you have a Betbooks account. Unsubscribe from these emails: ${url}`,
  ].join('\n\n');
  const html = emailLayout({
    preheader: paras[0] ? paras[0].slice(0, 90) : subject,
    heading: subject,
    bodyHtml: paras.map((p) => `<p style="margin:0 0 12px;">${esc(p).replace(/\n/g, '<br>')}</p>`).join(''),
    button: { label: 'Open Betbooks', url: config.appUrl },
    afterButtonHtml: `<p style="margin:0;font-size:13px;line-height:1.6;color:#6b7280;">Already added Betbooks to your home screen? Open it from the icon there. Links in emails open in your browser instead, so your phone can’t send you straight into the app.</p>`,
    footerNote: `You’re getting this because you have a Betbooks account. <a href="${esc(url)}" style="color:#6b7280;">Unsubscribe from these emails</a>.`,
  });
  return {
    subject, text, html,
    // Mail apps show their own "Unsubscribe" button from these (RFC 8058 one-click).
    headers: {
      'List-Unsubscribe': `<${url}>, <mailto:support@betbooks.co.uk?subject=Unsubscribe>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

// ---- Who gets it ------------------------------------------------------------------
export const recipients = () =>
  db.prepare('SELECT id, email, username FROM members WHERE email_optout = 0 ORDER BY created_at').all();

export const optedOutCount = () => db.prepare('SELECT COUNT(*) n FROM members WHERE email_optout = 1').get().n;

// ---- Sending ----------------------------------------------------------------------
// One send runs at a time, in the background, a little slower than the mail
// provider's rate limit. Progress is held in memory for the owner's screen.
let job = null;
export const jobStatus = () => job;

export async function runCampaign({ subject, message, to = recipients(), send = sendMail, delayMs = 700 }) {
  if (job?.running) throw new Error('A send is already in progress.');
  const campaign = `c-${Date.now()}`;
  job = { running: true, campaign, total: to.length, sent: 0, failed: 0, startedAt: Date.now(), finishedAt: null };
  const record = db.prepare('INSERT OR IGNORE INTO email_sends (campaign, user_id, sent_at) VALUES (?, ?, ?)');
  (async () => {
    for (const user of to) {
      try {
        const r = await send({ to: user.email, ...campaignEmail({ user, subject, message }) });
        if (r?.delivered) { job.sent++; record.run(campaign, user.id, Date.now()); } else job.failed++;
      } catch { job.failed++; }
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    }
    job.running = false; job.finishedAt = Date.now();
    console.log(`[campaign] ${campaign}: sent ${job.sent}, failed ${job.failed} of ${job.total}`);
  })();
  return { campaign, total: to.length };
}
