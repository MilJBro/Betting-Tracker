import { Router } from 'express';
import { db } from '../lib/db.js';
import { verifyUnsubscribe } from '../lib/campaign.js';

const router = Router();

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | Betbooks</title></head>
<body style="margin:0;background:#0b1120;color:#e5e7eb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;display:grid;place-items:center;min-height:100vh;padding:20px;">
<div style="max-width:420px;text-align:center;"><div style="font-size:28px;font-weight:800;margin-bottom:18px;">Bet<span style="color:#22c55e;">books</span></div>
<h1 style="font-size:22px;margin:0 0 10px;">${title}</h1><p style="color:#94a3b8;line-height:1.6;margin:0 0 22px;">${body}</p>
<a href="/" style="display:inline-block;background:#22c55e;color:#04210f;font-weight:700;text-decoration:none;padding:12px 24px;border-radius:10px;">Go to Betbooks</a></div></body></html>`;

// One click, no sign-in: switches tips/reminder emails off for that account. It
// answers both GET (the link in the email) and POST (mail apps' one-click
// unsubscribe button). Account emails like password resets are never affected.
function handle(req, res) {
  const u = String(req.query.u || '');
  const t = String(req.query.t || '');
  if (!verifyUnsubscribe(u, t)) {
    return res.status(400).type('html').send(page('That link isn’t valid', 'It may have been copied incorrectly. You can also switch these emails off in Betbooks under You → Emails.'));
  }
  db.prepare('UPDATE users SET email_optout = 1 WHERE id = ?').run(u);
  res.type('html').send(page('You’re unsubscribed', 'We won’t send you any more tips or reminder emails. You’ll still get account emails, like password resets.'));
}
router.get('/', handle);
router.post('/', handle);

export default router;
