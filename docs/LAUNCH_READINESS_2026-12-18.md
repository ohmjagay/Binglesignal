# BingleSignal launch readiness: 18 December 2026

Written for the launch on 19 December. It covers the code in `Binglesignal-main (21)` plus the patch that ships with this file.
Every statement is marked as **verified in your code**, **verified from the vendor's own documentation on 18 Dec 2026**, or **estimate**. I am not a lawyer, tax adviser or financial adviser; where a point needs one, I say so.

## The short version

- **The code is ready.** 374 of 374 tests pass. No secrets are committed. Every database table is private to your Worker. PayPal webhooks are verified with PayPal itself. Money actions are rate-limited. Backups, payment reconciliation and an hourly health check already run on GitHub Actions.
- **The risk is your account settings, not your code.** Four things must be true before you announce, and none of them can be seen from the repository: Cloudflare Workers **Paid**, Supabase **Pro**, **custom SMTP** in Supabase, and PayPal in **live mode with one real payment tested**. If the first or third is missing, launch day fails for most people.
- **The previous patch did not deliver two of your requests**: the newspaper-style homepage and the product tour that replaces "Example brief". Its own PATCH_NOTES list both as "not done". Both are built, tested and in this patch.

## 1. Scorecard: what you asked for

| Your request | State before this patch | State now |
|---|---|---|
| Logos beside every source in Featured, Read and Watch | **Working.** Bloomberg, BBC, CNN, CNBC and The Hill resolve to their logos (90 known outlets); an unknown source shows a coloured monogram. Verified in code and tests. | Unchanged. Optional hardening in section 2, item 9. |
| Morning and evening times for the 5/15/30 brief | **Working in code**, but it needs migration 018, and its 7 tests were not part of `npm test`. | Tests are in `npm test`. News refresh is timed to land before the default 7:00 AM and 6:00 PM briefs. |
| Newspaper-style homepage | **Not done.** | **Done.** Masthead with double rule, dateline and edition name, serif front page, ruled columns, phone layout. Dark and light. |
| Brief settings that matter to ranking | Explained in `BRIEF_SETTINGS_AUDIT.md`. Copilot added a 3-industry lens. | **14 industries**, matched to your real category ids, whole-word matching, capped boost, 7 tests. |
| "Example brief" replaced by motion graphics | **Not done.** | **Done.** An autoplay tour: Featured (5/15/30 minute buttons, time ring, a story opened and ticked Done), Read (search typed, list narrows), Watch (a video plays). |

Also found and fixed: Copilot made `npm test` pass by dropping `home-fixes.test.mjs` from the list instead of repairing it (a stale logo test). It is repaired and back in the suite.

## 2. Do these before you announce

### 1. Cloudflare Workers: switch to Paid ($5/month). Blocker.
- **Why (vendor docs):** Free allows 100,000 requests a day, then Cloudflare returns error 1027, and 10 ms of CPU per request, then error 1102. Paid includes 10 million requests and 30 million CPU-ms a month, then $0.30 per extra million requests.
- **Why (your code):** the homepage makes 2 API calls per visit (`/api/teaser`, `/api/markets`). 50,000 visitors use the entire free day before anyone signs in. Static files (HTML, CSS, JS, fonts) are free and unlimited, so only `/api/*` counts.
- **Why (measured):** composing one personalised brief from a 700-story pool took about **28 ms of CPU** on my test machine. That is nearly three times the free limit, so the free plan would fail even at low traffic. Your real pool size may differ, but the order of magnitude will not.
- **Estimated launch-month cost:** about $5 to $6 (roughly 2 million requests and under 15 million CPU-ms, both inside the included amounts).
- **Check:** Cloudflare, Workers & Pages, Plans. Then Workers, binglesignal, Metrics: no 1027 or 1102 errors.

### 2. Supabase: upgrade to Pro ($25/month). Blocker.
- **Vendor docs:** Free has a 50,000 monthly-active-user cap, 500 MB database, 5 GB egress, **no automatic backups**, and pauses after a week of inactivity. Pro has 100,000 MAU, 8 GB, 250 GB egress, no pausing, and a $10 compute credit that covers one Micro instance.
- Decide the **Spend cap** setting on purpose (Billing). Check Supabase's current wording on what happens when a quota is exceeded with the cap on, and choose before launch rather than during it.
- Compute: watch Reports, Database CPU on launch day. If it stays above about 70%, move to a larger compute size.

### 3. Supabase Auth email: configure custom SMTP. Blocker.
- **Vendor docs:** the built-in sender is for testing only. It allows **2 emails per hour** and delivers only to addresses on your own Supabase team. After custom SMTP is switched on, the default limit becomes 30 per hour.
- **Your code:** sign-up is email and password **with email confirmation** ("Check your email to confirm it"), and password reset also sends email. Without custom SMTP nobody outside your team can register by email. Only "Continue with Google" would work.
- **Do:** Authentication, Emails, SMTP Settings: enable custom SMTP with a provider (Resend, Postmark, Amazon SES, Brevo). Authenticate the sending domain (SPF, DKIM, DMARC). Then Authentication, Rate Limits: raise "emails per hour" to something like 1,000 or more. Check your provider's **daily** cap: many free plans allow only a few hundred emails a day.
- **Check:** sign up with a brand-new Gmail address and confirm the email arrives within a minute.

### 4. Supabase Auth: captcha, URLs, Google. Blocker if wrong.
- Your pages send a Cloudflare Turnstile token with every sign-up, sign-in, password reset and Google sign-in. Supabase must have **captcha protection enabled with the same Turnstile secret** (Authentication, Attack Protection). If it is off, the check protects nothing; if the secret is wrong, everyone is rejected.
- Site URL `https://binglesignal.com`; redirect URLs include `https://binglesignal.com/`; the Google OAuth client has the production callback.

### 5. Database: run migrations 001 to 018 in order. Blocker.
Your `docs/MANUAL_STEPS.md` and `docs/DEPLOYMENT_REMAINING.md` stop at 011 and describe Razorpay. **PayPal is the live payment rail** (migrations 015 to 018 matter). Run every file in `supabase/` in numeric order. 013 switches the free trial off and 014 switches it back on, so order matters. Then run this once; every row must say `true`, and the last query must return no rows:

```sql
select 'brief_slots column (018)' as check, exists (select 1 from information_schema.columns where table_schema='public' and table_name='user_profile_v2' and column_name='brief_slots') as ok
union all select 'industry column (007)', exists (select 1 from information_schema.columns where table_schema='public' and table_name='user_profile_v2' and column_name='industry')
union all select 'payments with invoice_no (017)', exists (select 1 from information_schema.columns where table_schema='public' and table_name='payments' and column_name='invoice_no')
union all select 'subscriptions (001)', exists (select 1 from information_schema.tables where table_schema='public' and table_name='subscriptions')
union all select 'billing_email_jobs (009)', exists (select 1 from information_schema.tables where table_schema='public' and table_name='billing_email_jobs');

-- should return no rows (every public table keeps row-level security on):
select tablename from pg_tables where schemaname='public' and not rowsecurity;
```

### 6. PayPal: live mode and one real payment. Blocker.
- Live app credentials, the live **plan id**, and the live **webhook** with the events listed in `docs/PAYPAL_SETUP.md`, pointing at `https://binglesignal.com/api/webhooks/paypal`.
- `https://binglesignal.com/api/health` must report PayPal in live mode.
- **Buy it yourself** from a second PayPal account, then check: the subscription row appears, the account shows Premium, the receipt appears under billing history, cancelling keeps access to the end of the period, and a refund removes access (your code treats a refund as expiry).
- Make sure the PayPal business account is fully verified (identity, linked bank). PayPal can review or hold funds on accounts with a sudden jump in volume (a common risk; I cannot verify your account).
- GitHub Actions secrets for `reconcile-paypal.mjs` (the nightly check that PayPal and your database agree) must be set.

### 7. Deploy and smoke test
`npm ci`, `npm test`, `npx wrangler deploy --dry-run`, `npm run deploy`. Then `/api/health`. Run the **Refresh briefing** workflow once by hand and confirm the homepage shows today's stories. Walk the whole path on a phone: homepage and tour, sign up, Featured, Read, Watch, logos visible.

### 8. LinkedIn preview
Your share card is correct (1200 x 630 image, canonical URL, title and description). LinkedIn caches previews, so open LinkedIn's Post Inspector with your URL once before posting to force a fresh scrape.

### 9. Recommended: serve publisher logos yourself (15 minutes)
Today every reader's browser fetches about 90 logos from Google's favicon service. It works, but it is a third-party dependency and it shows each reader's IP to Google. Run `node scripts/fetch-logos.mjs` on your computer (it needs internet; my sandbox cannot reach Google), commit `public/logos/`, and set `logoBase:'/logos/{d}.png'` in `public/config.js`. Static files are free on Cloudflare. If a logo fails to download, the monogram fallback still works.

### 10. Recommended: a Cloudflare rate-limit rule for `/api/*`
Your Worker limits only checkout, cancel, plan switch and account deletion (5 checkouts per 10 minutes, 3 cancels per hour, and so on). Everything else is open. One Cloudflare rate-limiting rule on `/api/*` (for example 120 requests a minute per IP) protects your request budget from a bot or a loop. Check which rule types your Cloudflare plan allows.

## 3. Capacity: 50,000 visitors, 1,000 to 2,000 subscribers

Estimates; assumptions are stated so you can change them.

| Item | Assumption | Result |
|---|---|---|
| Worker requests, launch day | 50,000 visitors x 2 calls, plus 5,000 sign-ups x about 10 calls | 150,000 to 250,000 (Free plan stops at 100,000) |
| Worker requests, first month | 100,000 visitor calls, plus 5,000 active users x 20 days x 2 sessions x 8 calls | about 2 million of the 10 million included |
| Worker CPU, first month | about 400,000 briefs x 28 ms | about 11 million ms of the 30 million included |
| Cloudflare cost | | about $5 to $6 |
| Supabase | Pro plan; 5,000 to 50,000 accounts | $25 plus compute; inside the 100,000 MAU and 8 GB |
| Database load | the story pool is cached at the edge for 30 to 90 minutes, so most requests never reach Postgres | low; watch the CPU graph on the day |
| Payments | 1,000 to 2,000 subscriptions at $5 | PayPal's fixed fee takes a large share of a $5 charge; check your fee schedule |

What was verified in code: `wrangler.toml` sends only `/api/*` to the Worker; the story pool is cached per Cloudflare location; the nightly job, health check and backup are scheduled; ranking is deterministic and does not change its input.

**The included load test (`loadtest/k6-static.js`)** ramps to 2,000 visitors on `/`, `/feed.json` and `/api/health`. It shows that static serving holds up, which Cloudflare does for free. It never calls `/api/brief`, where the CPU cost is. **Do not run it on the Workers Free plan**: it makes roughly 100,000 or more Worker calls (estimate: about 5,000 visitor-minutes at one `/api/health` call every 2.5 seconds), which is more than a whole free day, and your real readers would then get error 1027. On Paid it costs well under a cent. For a real test of the brief, sign in with a test account and call `/api/brief` a few hundred times at a gentle pace while you watch Workers CPU time.

## 4. Payments, invoices and subscriptions

- **One plan:** $5 a month in US dollars through PayPal, shown the same to everyone (`public/config.js`). **7-day free trial with no card**; after the trial the reader subscribes through PayPal. The Razorpay code is still in the repository but switched off (`RAZORPAY_ENABLED` unset). Ignore the Razorpay sections of the old docs.
- **Safety, verified in code:** the webhook signature is verified by calling PayPal's verification API; the subscription is re-read from PayPal instead of trusting the webhook body; the webhook certificate host must be paypal.com; creating a subscription is idempotent; the reader's id travels as `custom_id`; a duplicate or out-of-order event cannot corrupt access because state is re-read each time.
- **Invoices:** the Account page lists payments with a numbered receipt (migration 017) that opens as a printable page, and PayPal emails its own receipt. These are **receipts, not tax invoices**. If business customers ask for an invoice with your tax number and address, that is not built.
- **Tax (ask a professional):** PayPal does not add tax for you. Digital subscriptions sold to consumers in the EU or UK can carry VAT from the first sale for a seller outside those regions, and some US states tax software subscriptions once you pass their thresholds. If you operate from India, GST treatment of exported services has its own conditions. Put this question to your accountant this week; it is not a code task.
- **Refunds and cancellation:** `refund.html` explains them, the pricing page says "cancel any time from your Account page", and access runs to the end of the paid period. That is consistent.

## 5. Security and compliance

**Good, verified in code or scripts**
- No secrets in the repository (scanned for key, token and private-key patterns). `config.js` holds only public values: the Supabase publishable key and the Turnstile site key.
- All 32 tables keep row-level security on and are not readable by `anon` or `authenticated`; only your Worker, with the service key, reads them.
- Headers: HSTS, `X-Frame-Options: DENY`, `nosniff`, referrer policy, permissions policy. Static files are served with `no-cache`, so a deploy takes effect at once.
- Turnstile on sign-up, sign-in, reset and Google sign-in. TOTP two-factor sign-in exists. Account deletion exists and is rate-limited.
- Privacy page names the processors (Supabase, Cloudflare, PayPal, DeepSeek, Google, Turnstile, YouTube) and covers GDPR, California and "Do Not Sell".
- Daily database backup, nightly payment reconciliation, hourly site health check, weekly weight learning, all on GitHub Actions.

**Decisions only you can make** (your own `scripts/site-audit.mjs` raises them)
1. **Governing law.** `terms.html` says Indian law while the product targets US readers. Choose with a lawyer; it is flagged as a blocker in your audit.
2. **Who is behind it.** The About page names no person or company, and buyers of a paid product expect one (`BS.about` in `config.js`).
3. **Postal address.** Needed for commercial email (US CAN-SPAM) and expected on the Contact page. Set the `DELIVERY_PHYSICAL_ADDRESS` secret before any marketing or lifecycle email goes out.
4. **Content Security Policy is report-only**, so it blocks nothing. Switch it to enforcing after a week of clean browser consoles. Before then, remove the inline `onerror` handler on Watch thumbnails in `public/app.js`, because an enforcing policy would block it.

## 6. What this patch changes

| File | Change |
|---|---|
| `public/tour.js` (new) | The autoplay tour: three scenes, a testable clock, no network, fictional publishers only. |
| `public/home.css` (new) | The newspaper front page and the tour styles. Scoped to the homepage; no other page changes. |
| `public/index.html` | Masthead strip, tour in place of "Example brief", new stylesheet and script. |
| `public/landing.js` | Old example-brief code removed; edition name (Morning, Afternoon, Evening) set from the reader's clock. |
| `worker/src/industry.js` | 14 industries, real category ids (`b2bc` for SaaS), whole-word matching. |
| `worker/tests/tour.test.mjs` (new) | 15 tests: homepage wiring, timeline, clock, fictional content, no network. |
| `worker/tests/industry.test.mjs` (new) | 7 tests for the industry lens. |
| `worker/tests/home-fixes.test.mjs` | Stale logo test removed (it lives in `logos.test.mjs`). |
| `package.json` | `npm test` now also runs the slots, home-fixes, tour and industry tests. |
| `.github/workflows/refresh-briefing.yml` | Two extra news refreshes before the US morning and evening briefs; comment corrected. |
| `docs/LAUNCH_READINESS_2026-12-18.md` | This file. |

**Tour behaviour, checked in a real browser (21 checks, all passing):** it autoplays and loops Featured, Read, Watch; the Pause button freezes it and Play resumes it; hover pauses and leaving resumes; scrolling it off screen or hiding the tab pauses it; a tab click switches scene without freezing it; with "reduce motion" on it does not autoplay and shows a still frame, and pressing Play starts it; the keyboard reaches the button with a visible focus ring, and Enter always works; without JavaScript a plain description shows instead of an empty box; no script errors. I also viewed every scene in dark, light and at phone width. Phone header fix included: on a phone the three header links previously wrapped into two-line buttons; they now sit on their own row.

## 7. Launch-morning runbook

1. Cloudflare Paid, Supabase Pro, custom SMTP, Turnstile in Supabase. (Section 2, items 1 to 4.)
2. Run migrations, then the verification SQL.
3. Deploy. `/api/health` is healthy and says PayPal live.
4. One real $5 payment, cancel, refund.
5. Run **Refresh briefing** by hand. The homepage shows today's stories.
6. Sign up with a fresh external email. The confirmation arrives. The trial shows.
7. Phone check. LinkedIn Post Inspector. Post.

**During the day, watch:** Cloudflare Workers metrics (errors 1027 or 1102 mean the plan is wrong; request errors and CPU p99); Supabase Reports (Database CPU, Auth emails, API errors); PayPal developer dashboard, Webhooks, Events (failed deliveries); GitHub Actions failure emails; `/api/health`.

| If you see | Likely cause | Do this |
|---|---|---|
| Sign-ups succeed but no email arrives | SMTP missing, or hourly email limit reached | Section 2, item 3 |
| "Email address not authorized" | Built-in Supabase sender still in use | Enable custom SMTP |
| Error 1027 on the API | Workers Free daily limit | Upgrade to Paid |
| Error 1102 on `/api/brief` | Workers Free CPU limit | Upgrade to Paid |
| Everyone fails the security check | Turnstile secret mismatch in Supabase | Section 2, item 4 |
| A paid reader still sees "free" | Webhook not delivered | PayPal, Webhooks, Events, resend; or run the reconcile workflow by hand |
| Something broke after deploy | | Cloudflare, Workers, Deployments: roll back to the previous version |

## 8. First week after launch

- Switch the Content Security Policy to enforcing (item 4 above).
- Self-host the logos if you have not.
- Email or push reminder at each reader's chosen morning and evening time. Today the briefs are web-only: they are built for that exact minute when the reader opens them, but nothing nudges the reader at that time.
- Tax and legal decisions in section 5.
- Read the account Metrics: completion rate, "useful" rate, repeat-story rate (the events already exist).

## Sources (checked 18 Dec 2026)

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Supabase pricing: https://supabase.com/pricing
- Supabase custom SMTP: https://supabase.com/docs/guides/auth/auth-smtp
- Brevo's Supabase SMTP guide (states the 2 per hour test limit and the 30 per hour default after custom SMTP): https://developers.brevo.com/docs/supabase-smtp-integration
