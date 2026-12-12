# BingleSignal launch build: what changed and what you do by hand

This build contains every fix from the launch-readiness report plus the redesigned Featured brief, Read, Watch and homepage.
Everything below was checked with the automated tests (335 tests) and by running the real pages in a headless browser with sample data.
It was **not** run against your live Supabase, PayPal, Cloudflare or DeepSeek accounts: that part is yours, and the steps are below.

---

## A. Do these by hand, in this order (about 90 minutes)

### 1. Supabase: run the new database file (5 min)
Supabase -> SQL Editor -> New query -> paste the whole of `supabase/017_launch_hardening.sql` -> Run.
It is safe to run twice. It closes the open "events" door, adds the payments ledger, usage counters and daily clean-up.
If you see a notice about `pg_cron`, open Database -> Extensions, switch `pg_cron` on and run the file again. If you do not, nothing breaks: the "Site health" GitHub workflow runs the same clean-up every night.

### 2. Supabase sign-up emails (20 min). This is the most likely launch-night failure.
- Authentication -> Emails -> SMTP Settings: turn on **custom SMTP** (Brevo or Resend, free tier; verify your domain with the DNS records they give you).
- Authentication -> Rate Limits: raise "emails per hour" to match your plan.
- Authentication -> Sign In / Providers -> Email: set the minimum password length to **10**. Check that "Confirm email" is the way you want it.
- Make sure Cloudflare Turnstile is on for sign-ups (your site key is already in `public/config.js`).
- Tonight, lead with "Continue with Google": it needs no email at all.

### 3. GitHub secrets (10 min)
Repository -> Settings -> Secrets and variables -> Actions.
- New secrets (same values as in Cloudflare): `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`. This switches on the nightly PayPal check.
- `BACKUP_PASSPHRASE`: at least **24 random characters** (the backup now refuses a shorter one). Save it in a password manager: without it the backups cannot be opened.
- Already needed and should exist: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `DEEPSEEK_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.

### 4. Deploy to Cloudflare (10 min)
```
npm install
npm test            # 333 pass here; the 2 email-forwarding tests need the real postal-mime package, which npm install gives you
npx wrangler deploy
```
Then open `https://binglesignal.com/api/health` and check: `paypal_mode` is `live`, `rails.paypal` is `true`, `razorpay_enabled` is `false`.

### 5. PayPal (30 min, see section D for testing without a card)
Live app -> Webhooks: URL `https://binglesignal.com/api/webhooks/paypal`, the 10 events listed in `docs/PAYPAL_SETUP.md`, and the Webhook ID must equal the `PAYPAL_WEBHOOK_ID` secret in Cloudflare.
Subscriptions -> plan: $5.00 USD monthly, no trial (the trial is handled by the site), "automatically bill outstanding" on.

### 6. Optional but recommended: Workers KV (15 min). Protects the free Supabase 5 GB allowance.
```
npx wrangler kv namespace create CONTENT
```
Paste the id it prints into the commented `[[kv_namespaces]]` block in `wrangler.toml` (remove the `#` signs), redeploy.
Cloudflare -> My Profile -> API Tokens: add **Workers KV Storage: Edit** to the token you already use for `CLOUDFLARE_API_TOKEN`.
GitHub -> add the secret `CLOUDFLARE_KV_NAMESPACE_ID`. From the next "Refresh briefing" run, readers are served from KV and never touch Supabase for story content.

### 7. DeepSeek
Top up when you are ready. Until then the pages show "AI summary pending" instead of blanks, and the Featured brief still works from headlines.
Spending is capped by default: 250 new summaries per run, 60 from full article text (change with the repository variables `MAX_NEW_NOTES` and `DEEP_SUMMARY_TOP`).

### 8. Two things only you can decide
- `public/terms.html` says the terms are governed by the laws of **India**. Your own site audit marks this as a blocker for a US launch. Ask a lawyer what to put there.
- Publisher rights: WSJ, Bloomberg and similar feeds in a paid product. Read the "Legal and business" section of the report and decide which feeds to keep.

### 9. Clean the public repository
Internal strategy documents now live in `docs/private/` (ignored by git). If you pushed `BINGLESIGNAL_RESEARCH_BOOK.md` or `document.md` before, they are still in the history: run `gitleaks detect` over the repository and consider making the history private.

---

## B. What changed

**Launch-critical fixes**
- Pricing table: a missing comma silently dropped two rows (fixed; a test now guards the table).
- Marketing claims now match the product ("refreshed every 3 hours", "No ads or sponsored stories inside your briefing").
- Homepage is now a static file (`run_worker_first = ["/api/*"]`): it can no longer be taken down by the Worker's 100,000-requests-a-day limit. Publisher logo requests were removed (letter badges).
- Cancel during the free trial: people who subscribed in their trial can now cancel in the app, are never charged, and keep their trial days.
- PayPal ledger (`payments`) with billing history and printable receipts on the Account page; audit trail of every subscription change.
- "Delete my account" (stops PayPal billing first, then removes the account).
- Nightly PayPal reconciliation (`scripts/reconcile-paypal.mjs`), database-size watch and clean-up (`scripts/nightly-maintenance.mjs`), health check every hour with a 7-hour freshness limit.
- Caching: 90-minute cache with a 6-hour "stale" copy, one background refresh instead of a stampede, smaller pools (700 / 400 rows), optional Workers KV publishing (`scripts/publish-artifacts.mjs`).
- Per-person write limits on feedback, profile, watchlist and usage; the open `events` insert policy is removed (in SQL 017).
- Backups are encrypted with 600,000 key-derivation rounds and refuse a short passphrase. Ingest reads less from Supabase (48 hours / 1,200 rows).

**Featured brief (the hero)**: time ring built from your stories, run-of-show timeline with start times, "If you only have 60 seconds", thread / confirmed / watchlist filters that re-pack your time, Focus mode (keyboard and swipe), Undo, Listen (browser voice), keyboard shortcuts, honest labels (Breaking only under 90 minutes, Developing after), confidence and stakes, "what we left out" always shown, graceful display when AI summaries are missing, light and dark themes, phone layout with a bottom tab bar.

**Read**: topic-coloured cards with source badges and outlet counts, search, topic filters with counts, sort (for you / newest / most covered), card and list layouts, near-duplicate stories folded into "N related stories".

**Watch**: a large top pick, themed thumbnails with a play button, topic filters, view counts, "why it matters" note.

**Homepage**: new hero with an interactive 5 / 15 / 30 minute example, trust strip, how it works, features, price, FAQ and a closing call to action. Signed-in visitors now land on the Featured brief.

**Usage numbers**: `/api/usage` counts which features are used (one batched request per visit). Read them in Supabase with, for example:
`select feature, action, sum(n) from usage_counters where day >= current_date - 7 group by 1, 2 order by 3 desc;`
`select * from daily_rollup order by day desc, metric limit 60;` (after `select refresh_daily_rollup();`)

---

## C. If something goes wrong
- Site shows Cloudflare error 1027 (quota): you are on the free plan and went over 100,000 requests. Buy Workers Paid ($5 a month) and the limit becomes 10 million.
- Server error on the brief, error 1102 (CPU): the same fix.
- Roll back the site: `git revert` the last commit and `npx wrangler deploy`, or Cloudflare -> Workers -> Deployments -> roll back.
- Bring the headline pre-render for search engines back (costs one Worker request per homepage visit): in `wrangler.toml` set `run_worker_first = ["/api/*", "/"]`.
- The new SQL cannot be undone by the app, but nothing in the app breaks if it has not been run: usage pings and billing history quietly do nothing.

## D. Testing PayPal without an international card
1. developer.paypal.com -> Testing tools -> Sandbox accounts: create a fake Business and a fake Personal account.
2. Create a second free Supabase project and a second Worker (for example `binglesignal-staging`) with sandbox values: `PAYPAL_ENV=sandbox`, the sandbox client id/secret, plan id and webhook id. Never put sandbox values in the real Worker.
3. Run the 12 cases in section 6.2 of the report (sign-up, subscribe in trial, cancel in trial, failed payment, refund, duplicate click, webhook replay, wrong signature).
4. For one real payment ask a friend outside India to subscribe for $5, then cancel and refund it (cancel first, then refund).

## E. Honest limits of this build
- Checked: unit and integration tests, JavaScript and YAML syntax, the pages rendered in headless Chromium (desktop, phone, dark and light) with sample data.
- Not checked: your live Supabase, PayPal, Cloudflare, DeepSeek and GitHub settings, real phones, Safari, real traffic. Do the 20-minute walk-through in the report's "Tonight" checklist.
- The content-security policy is still report-only (turning it on without a week of clean reports could break the page).
- Razorpay stays dormant; PayPal is the only payment route.
- The AI summary quality depends on DeepSeek being topped up.
