# Betbooks: notes for Claude

Betbooks (betbooks.co.uk) is a betting tracker. Users log bets and see profit, ROI, win rate and charts. It also has a Telegram bot that reads tips and bet slips with AI, a PWA with offline mode and push notifications, and a free/Pro plan.

## Layout
- npm workspaces monorepo. Node 20.x only (newer Node breaks the `better-sqlite3` install).
- `client/`: React + Vite. Pages in `src/pages`, shared pieces in `src/components`, state in `src/context`. `public/sw.js` is the service worker.
- `server/`: Express + SQLite (`better-sqlite3`). Routes in `src/routes`, logic in `src/lib`. Telegram bot is `src/lib/telegramBot.js`; AI slip/tip reading is `routes/scan.js`, `lib/tipReader.js`, `lib/tipParse.js`.
- Hosting: Render. Pushing to `main` auto-deploys. Settings and secrets live in the Render dashboard, never in the repo. See `DEPLOY.md`.

## Running and testing
- Install: `npm install` at the repo root.
- Server tests: `cd server && npm test`. Occasionally flaky under load from port collisions, so re-run before assuming a real failure.
- Client tests: `cd client && npm test`. Build check: `cd client && npx vite build`.
- Always run both test suites and the build before deploying.

## How the owner likes to work
- Deploy straight to `main` (commit, push the working branch, merge to `main`, push). Do not open pull requests unless asked.
- Say what you did in plain English. The owner is not a developer, so give step-by-step "dummies" instructions for anything done outside the code.
- UI: clean, uncluttered and consistent with the existing app (rounded cards, the green accent, list rows like the side menu). Dislikes boxy layouts, jumpy animations and confirmation pop-ups for things that should just happen. Gestures must feel smooth.
- Test UI changes in a real browser (Playwright, phone-sized viewport) before shipping. The owner uses an iPhone (installed PWA) and a Windows PC.
- Keep personal details out of commits, logs and any outside service.
- The owner's account is always Pro (set by `ADMIN_EMAILS`), unless the owner switches on "View as a free user" (side menu or Account → Owner; `users.preview_free`, `POST /api/plan/preview`). While it's on, every server-side Pro check treats them as free and an amber bar shows across the app; Insights and other owner pages still work.
- Never put a model name or version in commit messages, code comments or docs.

## Switched off or parked on purpose
- Community (`FEATURES.community` in `client/src/features.js`): hidden from the app and menus.
- Racing (`FEATURES.racing`): built (server `lib/racing`, `routes/racing.js`, page `pages/Racing.jsx`) but hidden. It runs on a made-up demo data feed. Needs a real data supplier before it can be turned on.
- App Store / Google Play / Windows packaging: put to one side. Open question: Apple and Google require their own in-app purchase for digital subscriptions, and Pro currently uses Stripe. Decide this before building store versions (PWABuilder scan was clean; screenshots are in `client/public/screenshots`).
- Football stats page: only an idea so far (would need a paid football data API, so check licensing first).

## Things to know about the code
- Bet types are Single, Double, Treble, Accumulator (4+) and Bet builder. Each-way: the stored stake is the doubled total. "Evens"/"evs" is accepted as odds in every format. CSV export carries each-way terms, boost and legs (`client/src/csv.js`) so a re-import gives the same bets back.
- Telegram tip reading: free users get 5 tip reads and 5 scans a month, counted separately. Bets from tips are always auto-added (uncertain ones with a note). The owner can run an accuracy check from the Users page in the app (the real AI cannot be tested without an API key).
- Telegram bot is the headline feature, so it is shown in four places: its own section on the landing page (`pages/Login.jsx`, `.lp-tg`), a "Telegram bot" row in the side menu (hidden for guests or if the bot is off; shows "Set up" until connected), a dashboard card for every full account that hasn't connected it (`components/TelegramNudge.jsx`; "Not now" hides it for 7 days, then it returns), and the Telegram card first in Account.
- Telegram Pro nudge: free accounts get a message after their 4th ("1 left") and 5th ("last one") tip read, and when they try a 6th, each with the date the reads come back and a "See Pro" button (`proNudge` in `lib/telegramBot.js`; a plain link when `APP_URL` isn't https).
- `server/src/lib/aiAlert.js` emails the owner when the AI account runs out of credit.
- Offers (`/offers`, `server/src/routes/offers.js`, `lib/offers.js`): free bets and boosts people have been given, with expiry dates, and a push reminder the day before they run out. Logging a bet that was placed with a free bet (stake not returned) is not supported yet.
- Scan and Pro nudges (`client/src/scanTip.js`): after someone types a bet in by hand, a card points at scanning after their 1st, 4th and 9th typed bet (the 9th also mentions Pro). Counted per person on the device; scanning or "don't show again" stops the scan ones. Other Pro prompts in the same file: a free account's scans running low (1 or 0 left), a win that passes a profit milestone, and a bet that names a tipster (separate tracker is Pro). They share one card and wait about a day between Pro prompts. Free accounts also see a blurred Performance preview (`/api/bets/analytics/preview`, labels and direction only, never amounts).
- Guest start (`FEATURES.guestStart` in `client/src/features.js`): the landing page's "Get started" creates a guest account (`POST /api/auth/guest`, `users.is_guest = 1`, made-up `@guest.invalid` email) that goes through the questions and into the app. A guest can look around and fill the add-bet form in but **cannot save a bet**: pressing Save opens the "create an account" sheet, and the bet is saved the moment the account exists (`POST /api/auth/upgrade`, same user row). The server enforces it too (`POST /api/bets` returns 403 `needAccount` for guests). Guests are also blocked from scans, billing, Telegram, push and sharing (`lib/guests.js`), never appear in Insights counts (the `members` view) or emails, and empty guests are deleted after 30 days. Set the flag to false to go back to the old sign-up form.
- Sign-up answers shape the starting layout (`client/src/personalise.js`, applied once at the end of `pages/Onboarding.jsx`, all changeable later): the goal picks the four dashboard tiles, betting on exactly one sport pre-fills it and hides the sport box (`defaults.sport`, `fields.sport`), following tipsters puts the Tipster box first on the bet form and shows a Telegram set-up card on the dashboard, and the weekly-bets answer (`profile.volume`: few / some / lots) opens the latest month on My bets (few) or adds an Open bets tile (lots). The last sign-up screen lists what was set up.
- Home screen widgets: `settings.dashWidgets` is an ordered list of `{ key, enabled }` (tiles, profit, quickStats, recent, openBets, bankroll, offers). The Dashboard builds each as a block and renders the enabled ones in order; "Edit home" (`components/EditHomeSheet.jsx`) toggles them and reorders them by dragging a handle (pointer events, so mouse and touch; hidden up/down buttons for keyboards). Catalogue and tidying: `client/src/dashWidgets.js` and `normaliseWidgets` in `server/src/lib/defaults.js` (unknown keys dropped, new widgets added at the end, switched off). The first-run empty dashboard is separate and not widget-based.
- What's Pro (keep `client/src/components/PlanCards.jsx`, `server/src/lib/plan.js` and the Account plan card in step): AI scans (free 5 a month), Telegram tip reads (free 5 a month), the Stats/Performance page, a second tracker, CSV import, an unbadged share page, and the four "deeper stat" dashboard tiles (best win, biggest loss, current and longest streak; `PRO_TILES` in `client/src/personalise.js`, shown to free accounts as locked tiles). CSV export is free. The server enforces scans, Telegram reads, analytics, trackers and import; the deeper tiles are a feature lock only, since they are worked out in the app from the person's own bets.
- Pro "unlimited" scans have a fair-use ceiling: `PRO_SCAN_FAIR_USE` (default 300 a month, `lib/plan.js`). At the ceiling the scan route returns 429 with a plain message (not an upgrade prompt), the bet form warns when 10% is left, the owner is exempt, and the Terms and plan lists say "fair use". Telegram tip reads for Pro have only the per-hour limit so far.
- The calculators (`/calculators`, `client/src/calc.js`) are public pages, also shown inside the app when signed in.
- iOS installed-app quirks matter: swipe-back is disabled, status bar and viewport have special handling.
