# Brief settings: what really changes your ranking (code audit)

Checked by reading worker/src/ranking.js, worker/src/briefing.js and the setup forms.

## Settings that DO change the brief
| Setting | What it does |
|---|---|
| Role | Sets the starting topic weights and the wording of "why it matters" |
| Interests | Main "fit" score for every story |
| Decisions you make | Boosts stories close to those decisions |
| Region, state, city | Local boost and region filter |
| Watchlist (company:, person:, regulator:, keyword:) | Highest priority: a match goes to the top |
| Never show / muted sources | Hard filters, the story never appears |
| Depth | Reading-time estimate, so it changes how many stories fit your minutes |
| Likes, skips, saves, hides | Learned weights that adjust ranking over time |

## Settings that did NOT change the brief (found)
1. **Industry / sector**: saved, but nothing in ranking.js reads it. Typing "United Health Group" there does nothing. This is the clearest broken setting.
2. **Morning / Evening tick boxes (cadence)**: saved, never read by the scheduler or the page. This is why ticking Evening gave no evening brief. FIXED in this patch (real morning and evening briefs with their own times).
3. **Time zone**: only chose the "mode" by hour. Now also used to build the morning/evening briefs at the exact local minute.
4. **Delivery time and channel**: only used by the email/Telegram edition scheduler (email is paused), never by the web brief.
5. **Brief length (5/10/15)**: only used for emailed editions; the Featured page ignored it. Now each brief has its own 5/15/30 length.

## One feature worth adding to this section: Industry lens
Make "Industry" real and add company suggestions.
- Replace the free-text box with industry chips (Healthcare, Fintech, SaaS, Energy, Retail, Public sector, Media, Manufacturing...) plus "Other".
- Each industry maps to topic categories AND a keyword list (healthcare: payer, hospital, FDA, CMS, Medicare, prior authorization, UnitedHealth...). Boost `fit` for stories whose categories or text match.
- If the text looks like a company name (like "United Health Group"), offer one tap: "Add UnitedHealth Group to your watchlist".
- Measure it: compose a brief with and without the industry set and check how many of the top 8 change. If it is 0, the lens is not working.

### Copilot prompt (paste into VS Code)
"In worker/src/ranking.js add an industry lens. Create worker/src/industry.js exporting INDUSTRIES = { healthcare: { categories: ['health','pharma'], keywords: [...] }, fintech: {...}, saas: {...} } and a function industryBoost(profile, candidate) returning 0 to 0.25 using profile.industry (match by slug or by keyword text). Call it inside scoreCandidate and add it to the fit score. Add tests in worker/tests proving that setting industry changes at least 2 of the top 8 stories on a sample pool and that an empty industry changes nothing."
