# BingleSignal US release: Featured 15 Minutes, US focus, trust fixes

Older documents in this folder describe the India-era setup (Razorpay, INR, GST); treat this file as current.

Read this first. It says what changed, how to deploy it in the right order, what only you can decide, and what to build next.
Everything below was checked with the repo's test suite (`npm test`) and `node scripts/site-audit.mjs`. Things that need the internet
(live feeds, Supabase, PayPal, DeepSeek, a browser) could not be run where this was built and are marked **Verify**.

---

## 1. What changed

| Area | Before | Now |
|---|---|---|
| "How we choose news" page | Page, footer links, sitemap entry | **Removed.** `/how-we-choose-news` redirects to `/about` (`public/_redirects`). |
| AI disclosure | Explained on the removed page | Kept in one honest paragraph on About ("written with AI… use the link"), on every Featured 15 screen, and the Privacy Policy still names the processor. See section 4 for why. |
| Country | India first everywhere | **United States only.** US-first country picker, US sources, US market panel, US sports (NFL, baseball), US roles and decisions. |
| Money | Rupees, GST, UPI, Razorpay first | **US dollars through PayPal.** Razorpay is off unless `RAZORPAY_ENABLED=true` (rollback only). |
| Ranking | One flat score, fixed 10 items | **New engine** (`worker/src/ranking.js`): quality gates, 8 scores, time budget, variety, explanations. |
| Featured 15 Minutes | Did not exist | New first tab. Setup form, 60-second bottom line, ranked "connecting dots" list, live time budget, Done / Skip / Save. |

### Trust fixes found by the audit and already applied
- `security.txt` was in the repo root, but the site serves only `public/`, so it was **not reachable**. Moved to `public/.well-known/security.txt` (your `security@` address).
- The Contact page was titled "Grievance Officer", an Indian legal term. Renamed "Contact & Privacy Requests" (same named person, same response times).
- Stock-promotion headlines, Medium posts, shorts, and unvetted live streams are now filtered before they reach any reader.
- Security headers no longer allow Razorpay hosts.

### India removed
- `public/taxonomy.js`: removed India, Bollywood, Cricket, MSME-GST categories and Indian keywords (UPI, Sensex, kisan, Diwali…). Added NFL, Baseball, Small Business.
- `scripts/ingest.mjs`: removed 15 Indian publisher feeds, 7 Indian YouTube channels, Medium tag feeds. Added 31 US feeds (Federal Reserve, FTC, CISA, Bloomberg, WSJ, Washington Post, NYT, NPR, CNBC, Politico, The Hill, Axios, Fortune, Wired, STAT, Krebs, BleepingComputer, MarketWatch). Country editions come from `NEWS_EDITIONS` (default `US`).
- `worker/src/story-quality.js`: US publisher trust tiers; removed Indian word lists and rupee shopping patterns.
- `worker/src/markets.js`: S&P 500, Nasdaq, Dow, 10-year Treasury, WTI, gold, Bitcoin instead of Sensex/Nifty.
- Pricing page, `config.js`, Terms, Refund and Privacy pages: dollars and PayPal only. Rupee, GST, UPI and RBI wording removed.
- Default timezone and region are now US. Security headers no longer allow Razorpay hosts.
- `worker/tests/us-focus.test.mjs` fails if India/Razorpay text returns to any customer-facing file.

---

## 2. Deploy in this order

1. **Supabase → SQL editor:** run `supabase/016_featured_15.sql` (safe to run twice). Adds profile columns and `story_notes.role_impacts`.
   If you deploy the Worker first nothing breaks: it falls back to the old columns until the SQL is run.
2. **Check the feeds from your own machine:** `node scripts/ingest.mjs --check-feeds`. I could not reach the internet, so the 31 new feed URLs are
   from memory of their public RSS addresses. Delete any that report an error; the robot skips dead feeds anyway.
3. **GitHub:** set repository variable `NEWS_EDITIONS=US`. Leave `RAZORPAY_ENABLED` unset.
4. **Cloudflare Worker secrets:** set `DELIVERY_PHYSICAL_ADDRESS` (required before any email goes out). Keep PayPal secrets as they are. Deploy.
5. Open the site, sign in, click **FEATURED 15**, complete the setup form once, and check the brief reads well.
6. **Verify in a browser:** the Content-Security-Policy is still *report-only* (`public/_headers`). Open DevTools → Console on every page; if there are
   no violations, rename `Content-Security-Policy-Report-Only` to `Content-Security-Policy` so it actually protects readers.

---

## 3. Decisions only you can make (the audit's remaining blockers)

| # | Issue | Why it matters to a senior reader | What to do |
|---|---|---|---|
| 1 | **Terms say "governed by the laws of India"** (`public/terms.html`) | A US buyer's lawyer stops reading here. | Choose governing law and venue with a lawyer. This usually means a US entity (for example a Delaware LLC). I did not change it: it is a legal choice, not a copy edit. |
| 2 | **No named person or company on About** (`BS.about` in `config.js` is empty) | Executives trust people they can look up. | Fill your name, role, a short bio, LinkedIn, and the legal entity name. |
| 3 | **No postal address** on the site or in emails | CAN-SPAM requires one in commercial email. Buyers look for one on Contact. | Set `DELIVERY_PHYSICAL_ADDRESS`; add the same address to Contact. |
| 4 | **CSP is report-only** | It currently blocks nothing. | See deploy step 6. |
| 5 | **Privacy Policy and US state laws** | I replaced the India-law sentence with CCPA/CPRA and "other US state privacy laws". | Have counsel confirm the whole policy (retention periods, "do not sell or share" wording, deletion process). |

---

## 3b. About DeepSeek and the removed page

Removing the page does not change two facts, and I kept both visible on purpose:
- Summaries are AI-assisted. Telling people is what makes a senior reader trust the rest. It is also the safer position legally. The About page and every brief say so in one plain sentence.
- The Privacy Policy still names DeepSeek as the processor. Dropping a processor from a privacy policy while still using it is the kind of thing that turns into a legal problem.

What I changed instead is the part that actually concerns people, **where their data goes**:
- **No account data ever reaches an AI provider.** The new "why it matters to you" lines are written *once per story from public article text* for five kinds of reader (founder, engineer, investor, policy, executive). The Worker only *picks* one. Building a brief makes zero AI calls (`brief-api.test.mjs` checks that no AI host is contacted).
- If US readers object to the provider itself, you can switch with **no code change**: set `DEEPSEEK_BASE_URL` and `DEEPSEEK_MODEL` to any US-hosted, OpenAI-compatible endpoint, then update the one sentence in `privacy.html`. (House rule 11 says DeepSeek only; that rule is about code, and this is configuration.)

---

## 4. How the new ranking works (`worker/src/ranking.js`)

```
candidates ──► 1 GATES ──► 2 SCORE ──► 3 DE-DUPLICATE ──► 4 PACK THE TIME BUDGET ──► 5 EXPLAIN
```
1. **Gates (counted as "what we left out")**: muted sources, blocked topics, unknown one-off outlets, stale items, entertainment the reader never chose, shorts and unvetted live streams. A gate beats a score.
2. **Eight scores, 0 to 1**: *fit* (interests in your own priority order, role, decisions, meaning-vector similarity), *impact* (source tier, number of independent outlets, breaking, official source), *freshness* (half-life depends on mode), *location* (your city or state named in the story), *trust*, *watchlist*, *novelty* (not already shown), *feedback* (what you liked or skipped). Weights change by mode: morning favours fresh news, a weekly review favours importance (`MODES`, tested to sum to 1).
3. **De-duplicate** near-identical stories from different clusters.
4. **Pack the budget**: about 200 words a minute plus a few seconds per item; 5 / 15 / 30 minutes; at most ~7 items per 10 minutes. Greedy "maximal marginal relevance": reward score, punish repeating a story, theme or publisher. **It stops early rather than pad**, so a quiet day gives a shorter brief and hands the time back.
5. **Explain**: every item says why it is there (`Mentions Austin · Relevant to compliance & security`), which thread it belongs to, how long it takes, and whether it is confirmed.

What it fixes from your own screenshots (Nov 22 feeds): Bollywood songs and cricket commentary (removed with India), Medium SEO posts and "Buy This AI Stock Instead" promotion (blocked), live streams with 0 views (dropped), the same cyber story shown 5 times (merged into one thread), generic "may affect your work" text (replaced by per-role lines).

### Why "200 ranked from 250 candidates" hurts you
Ranking 80% of everything is sorting, not selecting, which is why weak items reach the top of a list. Selection needs a *large* pool and a *high bar*. Widen ingestion (more US feeds, more videos from curated channels) and let the gates cut.

---

## 5. Cost and model strategy (Dec 2026)

DeepSeek's official pricing page (checked Nov 2026) lists per 1M tokens: **Flash** $0.15 in / $0.60 out off-peak, $0.30 / $1.20 peak; **Pro** $0.66 / $1.98 off-peak, $1.32 / $3.96 peak. Prices change: re-check before you plan around them.

- **Shared lane (once per story, public text):** headline + summary + five role lines. Roughly 1.5k tokens in, 0.5k out. At Flash peak rates that is about $0.001 per story, or **around $0.50 a day for 500 new stories**, whether you have 10 readers or 10,000.
- **Per reader:** a brief is ranked in memory with no AI call, so the marginal AI cost per reader is **about $0**. Compare the common design where each reader's brief is rewritten by a model: roughly $0.002 to $0.01 per brief per reader.
- **Model choice:** do not pick from a blog post. Run a 100-story bake-off on your own feed, scored on faithfulness, concision and usefulness per role, and keep a second provider configured as a fallback. Use Flash for notes, and consider Pro only for lead stories.

---

## 6. Ideas, in the order I would do them

1. **Fix tagging at the source.** Today a story inherits the interest of the Google News feed that returned it, so unrelated items pick up tags (a song tagged *Business*, a politics clip tagged *Founder & Startups*). Require keyword evidence in the headline, or an AI category check, before a feed tag counts. Biggest quality win left.
2. **Show your working.** The "What we left out" box exists; add a weekly "you were right to skip these" note. Senior readers trust products that show what they dropped.
3. **Add Stripe** next to PayPal. Card plus Apple Pay converts better for US professionals than a PayPal-only checkout. (Not built: needs your Stripe account to test.)
4. **Real local news.** Pull a city feed for cities that have a subscriber (Google News geo feeds). The ranker already boosts any story naming the reader's city or state.
5. **Story memory for weekly and quarterly briefs.** `weekly` and `quarterly` modes exist in the ranker, but the pool only keeps ~7 days. Store top stories long-term to power the quarterly "what shifted" brief.
6. **Audio version** of the brief (text-to-speech) for commutes, after the text version proves itself.
7. **Calendar and watchlist triggers.** "Fed meeting tomorrow", "your watchlisted company files an 8-K": deterministic, high trust, cheap.
8. **Measure it.** Track completion rate, "useful" rate, and repeat-story rate per brief (the events already exist: `brief_completed`, feedback signals). Ship ranking changes only when those hold.

---

## 7. What I could not verify here
- Live RSS/YouTube feeds, Supabase, PayPal, DeepSeek and the deployed site (no internet in the build environment).
- Rendering in a real browser. The new view is covered by string-level tests (escaping, structure, accessibility attributes) and by syntax checks, but please open it once in Chrome and on a phone.
- 2 tests (`forward.test.mjs`) need the real `postal-mime` package; they pass on your machine after `npm install`.
