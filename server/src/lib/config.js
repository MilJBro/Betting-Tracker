import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = join(__dirname, '..', '..', 'data');
mkdirSync(dataDir, { recursive: true });

const isProd = process.env.NODE_ENV === 'production';

// --- JWT secret -------------------------------------------------------------
// Never ship a hardcoded default. In production a real secret is required.
// In development we generate one once and persist it so tokens survive
// restarts without anyone having to configure anything.
function resolveJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) {
    return process.env.JWT_SECRET;
  }
  if (isProd) {
    throw new Error(
      'JWT_SECRET must be set to a strong random value in production. ' +
        'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"'
    );
  }
  const secretFile = join(dataDir, '.jwt-secret');
  if (existsSync(secretFile)) return readFileSync(secretFile, 'utf8').trim();
  const generated = randomBytes(48).toString('hex');
  writeFileSync(secretFile, generated, { mode: 0o600 });
  console.warn(
    '[config] No JWT_SECRET set — generated a persistent dev secret at data/.jwt-secret'
  );
  return generated;
}

export const config = {
  isProd,
  port: Number(process.env.PORT) || 4000,
  jwtSecret: resolveJwtSecret(),
  jwtTtl: process.env.JWT_TTL || '30d',
  // Public URL of the app, used to build password-reset links in emails.
  appUrl: (process.env.APP_URL || `http://localhost:${Number(process.env.PORT) || 4000}`).replace(/\/$/, ''),
  // Optional CORS allowlist (comma-separated). Empty = same-origin only in prod.
  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // Emails allowed to see the private admin Insights page (comma-separated,
  // case-insensitive). Empty = nobody has admin access.
  adminEmails: (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || 'Betbooks <no-reply@betbooks.app>',
  },
  // X (Twitter) ad tracking: tells X when someone creates an account so its ads can find more people like them.
  // Off unless both are set in the host's settings (never in the repo). Pixel ID and the full sign-up event ID
  // (looks like tw-xxxxx-xxxxx) both come from the Events tab in the X Ads manager.
  xPixel: {
    pixelId: (process.env.X_PIXEL_ID || '').trim(),
    signupEvent: (process.env.X_SIGNUP_EVENT_ID || '').trim(),
  },
  // Telegram bot: lets people forward a tip to the bot and confirm it with one tap.
  // Only on when TELEGRAM_BOT_TOKEN is set (from @BotFather).
  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN || '',
    apiBase: (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/$/, ''),
    // Telegram sends this back in a header on every webhook call; anything without it is ignored.
    webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || '',
    // How long an unanswered "Track this bet?" waits before it's logged as not placed.
    tipTtlHours: Number(process.env.TELEGRAM_TIP_TTL_HOURS) || 6,
    sweepMs: Number(process.env.TELEGRAM_SWEEP_MS) || 60_000,
    // Settle reminders: first ask this long after a tip was tracked, then again after the
    // repeat gap if it's still open (at most 3 times). No messages during quiet hours.
    remindFirstHours: Number(process.env.TELEGRAM_REMIND_FIRST_HOURS) || 6,
    remindRepeatHours: Number(process.env.TELEGRAM_REMIND_REPEAT_HOURS) || 20,
    quietHours: process.env.TELEGRAM_QUIET_HOURS || '22-8',
    timezone: process.env.TELEGRAM_TZ || 'Europe/London',
  },
  // Bet-slip scanning (vision extraction). Optional — the feature is only
  // enabled when an Anthropic API key is configured.
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY || '',
    model: process.env.ANTHROPIC_MODEL || 'claude-opus-5',
  },
  // Stripe billing for Pro subscriptions. Billing is only enabled when a
  // secret key and a subscription price are configured; otherwise the app runs
  // fine with the free tier and the upgrade CTA is hidden.
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || '',
    // Publishable key (pk_...) — safe to expose to the browser. Needed to load
    // Stripe.js for the embedded, on-site checkout form.
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || '',
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
    priceId: process.env.STRIPE_PRICE_ID || '',
    // Human-readable price for the upgrade button, e.g. "£3.99 / month".
    priceLabel: process.env.STRIPE_PRICE_LABEL || '',
    // Yearly plan. The price ID must come from Stripe (empty until created);
    // the shown label/badge default so the site displays a price now and are
    // overridable via env. Change these to match once the Stripe price exists.
    priceIdAnnual: process.env.STRIPE_PRICE_ID_ANNUAL || '',
    priceLabelAnnual: process.env.STRIPE_PRICE_LABEL_ANNUAL || '£39.99 / year',
    annualSave: process.env.STRIPE_ANNUAL_SAVE || '2 months free',
    // Free-trial length in days before the first charge. Defaults to 7; set
    // STRIPE_TRIAL_DAYS=0 to disable the trial (charge immediately).
    trialDays:
      process.env.STRIPE_TRIAL_DAYS !== undefined && process.env.STRIPE_TRIAL_DAYS !== ''
        ? Math.max(0, Math.floor(Number(process.env.STRIPE_TRIAL_DAYS) || 0))
        : 7,
  },
  dataDir,
};

// True only when Stripe is fully configured (key + a price to subscribe to).
config.billingEnabled = !!(config.stripe.secretKey && config.stripe.priceId);
