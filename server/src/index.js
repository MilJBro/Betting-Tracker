import { telegramEnabled } from './lib/telegram.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { makeLimiter } from './lib/limits.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

import { config } from './lib/config.js';
import { FREE_SCAN_LIMIT } from './lib/plan.js';
import './lib/db.js';
import authRoutes from './routes/auth.js';
import betRoutes from './routes/bets.js';
import scanRoutes from './routes/scan.js';
import planRoutes from './routes/plan.js';
import billingRoutes from './routes/billing.js';
import { stripeWebhook } from './routes/stripeWebhook.js';
import trackerRoutes from './routes/trackers.js';
import settingsRoutes from './routes/settings.js';
import shareRoutes from './routes/share.js';
import communityRoutes from './routes/community.js';
import telegramRoutes, { telegramIdle } from './routes/telegram.js';
import { setupTelegram } from './lib/telegram.js';
import { expireTips, remindSettle } from './lib/telegramBot.js';
import pushRoutes from './routes/push.js';
import racingRoutes from './routes/racing.js';
import offerRoutes from './routes/offers.js';
import { blockGuests, blockGuestsExcept, purgeStaleGuests } from './lib/guests.js';
import { remindOpenBets } from './lib/push.js';
import { remindExpiringOffers } from './lib/offers.js';
import trackRoutes from './routes/track.js';
import adminRoutes from './routes/admin.js';
import unsubscribeRoutes from './routes/unsubscribe.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();

app.set('trust proxy', 1); // correct client IPs behind a reverse proxy

// Security headers. CSP is disabled here because the SPA is served as a
// static bundle; tighten it at your reverse proxy/CDN if desired.
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));

// The app's icons, manifest and screenshots are public, and tools like PWABuilder and app-store listings load them
// from their own pages. Helmet's same-origin resource policy would block that (it's why their preview showed a
// placeholder instead of the icon), so these files, and only these, are allowed to be embedded elsewhere.
app.use((req, res, next) => {
  if (/^\/(?:icon-\d+\.png|apple-touch-icon\.png|favicon[^/]*|manifest\.webmanifest|screenshots\/[^/]+|splash-v\d+\/[^/]+)$/.test(req.path)) {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  next();
});

// CORS: locked to an allowlist when provided, otherwise permissive in dev
// (the API and app are same-origin in production anyway).
app.use(
  cors(
    config.corsOrigins.length
      ? { origin: config.corsOrigins, credentials: true }
      : { origin: config.isProd ? false : true }
  )
);

// Bet-slip scanning takes an uploaded image, so it needs a larger body limit
// and its own rate limit (each call hits a paid vision model). Mounted before
// the global 1mb JSON parser so image payloads aren't rejected there.
const scanLimiter = makeLimiter({
  max: 30,
  message: 'Too many scans — please wait a few minutes and try again.',
});
app.use('/api/bets/scan', scanLimiter, blockGuests, express.json({ limit: '12mb' }), scanRoutes);

// CSV import can carry thousands of rows; give it a bigger limit before the
// global 1mb parser (which then no-ops since the body is already parsed).
app.use('/api/bets/import', express.json({ limit: '6mb' }));

// Stripe webhook needs the raw request body for signature verification, so it
// is mounted before the global JSON parser.
app.post('/api/billing/webhook', express.raw({ type: 'application/json' }), stripeWebhook);

app.use(express.json({ limit: '1mb' }));

// Rate limits on the auth endpoints, per real visitor address (see lib/limits.js).
//  · Password checks (login, change password, delete account) count only FAILED
//    attempts, so signing in correctly is never blocked: 20 wrong tries per 15 min.
//  · Sign-up and the password-reset endpoints count every request (they can be
//    abused even when they succeed, e.g. spam sign-ups or reset-email floods).
//  · Everything else here (notably GET /me, which every app launch calls) gets a
//    generous cap that only stops runaway loops.
const passwordLimiter = makeLimiter({
  max: 20,
  skipSuccessfulRequests: true,
  message: 'Too many attempts — please wait a few minutes and try again.',
});
const signupResetLimiter = makeLimiter({
  max: 20,
  message: 'Too many attempts — please wait a few minutes and try again.',
});
const sessionLimiter = makeLimiter({
  max: 300,
  message: 'Too many requests — please wait a few minutes and try again.',
});
const authGate = express.Router();
authGate.post(['/login', '/change-password'], passwordLimiter);
authGate.delete('/account', passwordLimiter);
authGate.post(['/register', '/guest', '/upgrade', '/forgot-password', '/reset-password'], signupResetLimiter);
authGate.use(sessionLimiter);

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Public pricing info so the logged-out landing page can show real plan prices.
app.get('/api/pricing', (_req, res) => res.json({
  billingEnabled: config.billingEnabled,
  priceLabel: config.stripe.priceLabel || '',
  priceLabelAnnual: config.stripe.priceLabelAnnual || '',
  annualSave: config.stripe.annualSave || '',
  // Whether the yearly plan can actually be checked out (a Stripe annual price
  // ID is configured). The label above shows regardless; this confirms wiring.
  annualEnabled: !!config.stripe.priceIdAnnual,
  trialDays: config.stripe.trialDays || 0,
  freeScanLimit: FREE_SCAN_LIMIT,
  // Whether the Telegram bot is switched on, so the landing page and sign-up questions only mention it when it works.
  telegram: telegramEnabled,
}));
app.use('/api/auth', authGate, authRoutes);
app.use('/api/bets', betRoutes);
app.use('/api/trackers', trackerRoutes);
app.use('/api/plan', planRoutes);
app.use('/api/billing', blockGuests, billingRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/share', blockGuestsExcept('/public/'), shareRoutes);
app.use('/api/community', blockGuests, communityRoutes);
app.use('/api/telegram', blockGuests, telegramRoutes);
app.use('/api/push', blockGuests, pushRoutes);
app.use('/api/racing', racingRoutes);
app.use('/api/offers', offerRoutes);

// Usage tracking beacon — high-frequency (a heartbeat per open tab), so give it
// a generous but bounded rate limit to blunt abuse.
const trackLimiter = makeLimiter({ max: 400, message: 'Too many requests.' });
app.use('/api/track', trackLimiter, trackRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/unsubscribe', unsubscribeRoutes);

// Serve the built client (production) with SPA fallback.
const clientDist = join(__dirname, '..', '..', 'client', 'dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(join(clientDist, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

const server = app.listen(config.port, () => {
  console.log(`Betbooks API running on http://localhost:${config.port}`);
  // Push notifications: nudge people about bets that are still open (checked every 10 minutes).
  setInterval(() => { remindOpenBets().catch((e) => console.error('[push] reminders failed:', e.message)); }, 10 * 60_000).unref();
  // Guest accounts nobody added a bet to are cleared out after a month.
  const sweepGuests = () => { try { purgeStaleGuests(); } catch (e) { console.error('[guests] cleanup failed:', e.message); } };
  sweepGuests();
  setInterval(sweepGuests, 6 * 3600_000).unref();
  setInterval(() => { remindExpiringOffers().catch((e) => console.error('[offers] reminders failed:', e.message)); }, 10 * 60_000).unref();
  // Telegram bot: register the webhook, then sweep for unanswered tips once a minute.
  if (config.telegram.token) {
    setupTelegram();
    const sweep = async () => {
      try { await expireTips(); await remindSettle(); } catch (e) { console.error('[telegram] sweep failed:', e.message); }
    };
    setTimeout(sweep, 5000).unref();
    setInterval(sweep, config.telegram.sweepMs).unref();
  }
});

// A new version going live stops this one. Finish the tips the bot is in the middle of reading first
// (otherwise Telegram has already been told "got it" and the tip is silently lost), then exit.
let stopping = false;
async function shutDown() {
  if (stopping) return;
  stopping = true;
  server.close();
  await telegramIdle(25_000);
  process.exit(0);
}
process.on('SIGTERM', shutDown);
process.on('SIGINT', shutDown);
