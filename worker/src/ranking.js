// BingleSignal ranking engine v2: builds a briefing that FITS A TIME BUDGET (5, 15 or 30 minutes) for one reader.
// Pure functions only: no network, no database, no AI call. Everything here is deterministic and unit-tested, and no account data ever leaves the Worker.
//
// How a brief is made, in order:
//   1. GATES      stories that must never reach a senior reader are removed first and counted ("what we cut"):
//                 muted sources, blocked topics, unknown one-off outlets, stale items, entertainment the reader never asked for.
//   2. SCORE      every survivor gets eight scores between 0 and 1 (fit, impact, freshness, location, trust, watchlist, novelty, feedback),
//                 combined with weights that depend on the mode (a morning pulse favours fresh news, a weekly review favours importance).
//   3. DE-DUPLICATE  near-identical stories from different clusters collapse into the stronger one.
//   4. PACK       a greedy "maximal marginal relevance" pass fills the time budget: it rewards score, punishes repeating the same story,
//                 theme or publisher, and stops early rather than pad the brief with weak items (a quiet day gives a shorter brief).
//   5. EXPLAIN    each item says why it is there, which thread it belongs to, and how long it takes. A short "bottom line" tops the brief.
import { publisherTrust, OPT_IN_CATEGORIES } from './story-quality.js';
import { industryBoost } from './industry.js';

export const BRIEF_MINUTES = [5, 15, 30];
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const lower = (x) => String(x || '').toLowerCase();
const words = (s) => (String(s || '').match(/\S+/g) || []).length;
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const clip = (text, max) => {
  const s = String(text || '').trim().replace(/\s+/g, ' ');
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1), at = cut.lastIndexOf(' ');
  return (at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.\-–—]+$/, '') + '…';
};

export function cosine(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length || !left.length) return 0;
  let dot = 0, ln = 0, rn = 0;
  for (let i = 0; i < left.length; i++) {
    const a = Number(left[i]), b = Number(right[i]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    dot += a * b; ln += a * a; rn += b * b;
  }
  return dot / Math.sqrt(ln * rn || 1);
}

// ---------- who the reader is ----------
// "Roles" used by the setup form. Old ids from earlier versions still work through ROLE_ALIASES.
export const ROLE_TEMPLATES = {
  ceo_founder: ['startups', 'business', 'policy', 'markets', 'ai'],
  cfo: ['markets', 'fintech', 'business', 'policy'],
  product: ['tech', 'ai', 'startups', 'business'],
  engineer: ['tech', 'ai', 'cyber', 'startups'],
  marketing_brand: ['business', 'tech', 'ecom', 'startups'],
  investor: ['startups', 'markets', 'fintech', 'business'],
  policy_gov: ['policy', 'law', 'world', 'business'],
  consultant: ['business', 'policy', 'tech', 'world'],
  legal: ['policy', 'law', 'markets', 'cyber'],
  healthcare: ['health', 'science', 'policy', 'business'],
  other: ['business', 'tech', 'world'],
};
export const ROLE_ALIASES = { legal_ca: 'legal', doctor: 'healthcare' };
// The five audiences the shared summary step writes a "why it matters" line for (from PUBLIC news text only, never from account data).
export const AUDIENCES = ['founder', 'engineer', 'investor', 'policy', 'executive'];
const AUDIENCE_OF = {
  ceo_founder: 'founder', product: 'engineer', engineer: 'engineer', investor: 'investor', policy_gov: 'policy', legal: 'policy',
  cfo: 'executive', marketing_brand: 'executive', consultant: 'executive', healthcare: 'executive', other: 'executive',
};
export const canonicalRole = (role) => { const r = ROLE_ALIASES[role] || role; return ROLE_TEMPLATES[r] ? r : 'other'; };

// What the reader is trying to decide. This is the strongest signal we have: a story that could change a decision outranks a merely related one.
export const DECISIONS = {
  compliance: { label: 'Compliance & security', cats: ['cyber', 'law', 'policy'], rx: /\b(breach(es)?|hack(ed|ers?|ing)?|ransomware|cyberattacks?|vulnerabilit\w+|privacy|data protection|compliance|sanctions?|fined?|subpoena|lawsuit|enforcement)\b/i },
  vendors: { label: 'Vendor choices', cats: ['tech', 'ai'], rx: /\b(outages?|price (hikes?|increases?|cuts?)|pricing|acquires?|acquisition|shuts? down|sunsets?|deprecat\w+|partnership|contract)\b/i },
  fundraising: { label: 'Fundraising', cats: ['startups', 'markets', 'fintech'], rx: /\b(funding|raises?|series [a-d]|valuations?|venture|vcs?|ipo|investors?)\b/i },
  hiring: { label: 'Hiring', cats: ['jobs'], rx: /\b(layoffs?|hiring|talent|labor market|wages?|unemployment|jobs report|remote work)\b/i },
  roadmap: { label: 'Product roadmap', cats: ['tech', 'ai'], rx: /\b(launch(es|ed)?|releases?|apis?|models?|platforms?|open[- ]source|beta)\b/i },
  markets: { label: 'Markets & portfolio', cats: ['markets', 'business'], rx: /\b(earnings|rate (cuts?|hikes?)|yields?|stocks?|inflation|fed|treasury|oil|tariffs?)\b/i },
  policy: { label: 'Policy & regulation', cats: ['policy', 'law'], rx: /\b(bills?|congress|senate|regulat\w+|executive order|supreme court|tariffs?|rulemaking|ban)\b/i },
};

const STATES = 'AL:Alabama,AK:Alaska,AZ:Arizona,AR:Arkansas,CA:California,CO:Colorado,CT:Connecticut,DE:Delaware,DC:District of Columbia,FL:Florida,GA:Georgia,HI:Hawaii,ID:Idaho,IL:Illinois,IN:Indiana,IA:Iowa,KS:Kansas,KY:Kentucky,LA:Louisiana,ME:Maine,MD:Maryland,MA:Massachusetts,MI:Michigan,MN:Minnesota,MS:Mississippi,MO:Missouri,MT:Montana,NE:Nebraska,NV:Nevada,NH:New Hampshire,NJ:New Jersey,NM:New Mexico,NY:New York,NC:North Carolina,ND:North Dakota,OH:Ohio,OK:Oklahoma,OR:Oregon,PA:Pennsylvania,RI:Rhode Island,SC:South Carolina,SD:South Dakota,TN:Tennessee,TX:Texas,UT:Utah,VT:Vermont,VA:Virginia,WA:Washington,WV:West Virginia,WI:Wisconsin,WY:Wyoming';
export const US_STATES = Object.fromEntries(STATES.split(',').map((pair) => pair.split(':')));
const STATE_BY_NAME = Object.fromEntries(Object.entries(US_STATES).map(([abbr, name]) => [name.toLowerCase(), abbr]));

function places(profile) {
  const out = [];
  const city = String(profile?.city || '').trim();
  if (city.length >= 3) out.push({ label: city, rx: new RegExp(`\\b${esc(city)}\\b`, 'i'), weight: 1 });
  const raw = String(profile?.state || '').trim();
  const abbr = raw.length === 2 ? raw.toUpperCase() : STATE_BY_NAME[raw.toLowerCase()];
  const name = abbr ? US_STATES[abbr] : '';
  if (name) out.push({ label: name, rx: new RegExp(`\\b${esc(name)}\\b`, 'i'), weight: 0.8 });
  return out;
}

// ---------- modes ----------
// Weights add up to 1 in every mode (a test checks this).
export const MODES = {
  morning: { label: 'Morning pulse', halfLifeH: 10, maxAgeH: 48, w: { fit: 0.28, impact: 0.18, fresh: 0.18, local: 0.08, trust: 0.10, watch: 0.10, novelty: 0.04, learned: 0.04 } },
  evening: { label: 'Evening wrap', halfLifeH: 14, maxAgeH: 72, w: { fit: 0.28, impact: 0.20, fresh: 0.14, local: 0.08, trust: 0.10, watch: 0.10, novelty: 0.04, learned: 0.06 } },
  weekly: { label: 'Weekly review', halfLifeH: 72, maxAgeH: 240, w: { fit: 0.28, impact: 0.30, fresh: 0.06, local: 0.06, trust: 0.12, watch: 0.10, novelty: 0.02, learned: 0.06 } },
  quarterly: { label: 'Quarterly shift', halfLifeH: 720, maxAgeH: 2400, w: { fit: 0.28, impact: 0.36, fresh: 0.02, local: 0.04, trust: 0.14, watch: 0.10, novelty: 0, learned: 0.06 } },
};
export const modeForHour = (hour) => (hour < 12 ? 'morning' : 'evening');

// ---------- threads: the story behind the stories ----------
const THREAD_RULES = [
  ['Cyber & trust', ['cyber', 'privacy']],
  ['AI & technology', ['ai', 'tech', 'gadgets', 'semis', 'cloud', 'robotics', 'space']],
  ['Capital & markets', ['markets', 'fintech', 'crypto', 'business', 'startups', 'jobs', 'smallbiz', 'ecom']],
  ['Policy & world', ['policy', 'law', 'world', 'local', 'climate', 'energy', 'edu']],
  ['Health & science', ['health', 'science', 'pharma']],
];
const threadOf = (categories) => {
  for (const [label, ids] of THREAD_RULES) if (categories.some((k) => ids.includes(k) && (label === 'Cyber & trust' ? k === 'cyber' || k === 'privacy' : true))) return label;
  return 'Top stories';
};

// ---------- time ----------
// About 200 words a minute, plus a few seconds to decide and to look. Videos always cost at least three minutes.
export function readSeconds(item, depth = 'balanced') {
  const base = { headlines: 25, balanced: 40, context: 60 }[depth] || 40;
  const read = Math.round((words(item.summary) + words(item.why_it_matters) + words(item.do_next)) / 3.4);
  const seconds = base + read;
  return item.v ? Math.max(180, seconds) : clamp(seconds, 30, 240);
}
const maxItemsFor = (minutes) => clamp(Math.floor(minutes * 0.7), 3, 20);   // about 7 items per 10 minutes: more than that is a feed, not a brief

function buildUser(profile = {}, watchlist = [], recentlyShown = []) {
  const declared = (Array.isArray(profile.interests) ? profile.interests : []).map((i) => (typeof i === 'string' ? i : i?.id)).filter(Boolean);
  const role = canonicalRole(profile.role);
  return {
    role,
    industry: profile.industry,
    audience: AUDIENCE_OF[role] || 'executive',
    declared,
    declaredSet: new Set(declared),
    roleCats: new Set(ROLE_TEMPLATES[role]),
    decisions: (Array.isArray(profile.decisions) ? profile.decisions : []).filter((d) => DECISIONS[d]),
    depth: ['headlines', 'balanced', 'context'].includes(profile.depth) ? profile.depth : 'balanced',
    vector: Array.isArray(profile.interest_vector) ? profile.interest_vector : null,
    region: String(profile.region || 'US').toUpperCase(),
    places: places(profile),
    watches: watchlist.map((w) => ({ term: String(w.term || '').trim(), kind: w.kind })).filter((w) => w.term.length >= 2),
    recent: new Set(recentlyShown),
    muted: new Set((profile.muted_sources || []).map(lower)),
    blocked: new Set([...(profile.blocked_topics || []), ...(profile.never_show || [])].map(lower)),
    learned: profile.learned_weights || {},
    lastBriefAt: Date.parse(profile.last_brief_at) || 0,
  };
}

function candidate(cluster, notes, user, now) {
  const sources = (Array.isArray(cluster.stories) ? cluster.stories : []).filter((s) => s && !user.muted.has(lower(s.s)));
  const rep = sources.find((s) => s.t && /^https:\/\//i.test(s.u));
  if (!rep) return null;
  const note = notes.get(cluster.story_id) || {};
  const categories = [...new Set([...(rep.k || []), note.category].filter(Boolean).map(lower))];
  const published = Date.parse(cluster.published_at) || (rep.d ? rep.d * 1000 : now);
  return {
    id: cluster.story_id, rep, note, categories,
    headline: note.headline || rep.t, summary: note.summary || '',
    n: Math.max(1, Number(cluster.source_count) || 1), tier: Number(cluster.source_tier) || 4,
    ageH: Math.max(0, (now - published) / 36e5), published,
    vector: Array.isArray(cluster.embedding) && cluster.embedding.length ? cluster.embedding : (Array.isArray(rep.embedding) ? rep.embedding : null),
    text: `${note.headline || rep.t} ${note.summary || ''}`,
    isVideo: !!rep.v,
    outlets: [...new Set(sources.map((s) => s.s).filter(Boolean))].slice(0, 4),
  };
}

const TIER_WEIGHT = { 1: 1, 2: 0.85, 3: 0.65, 4: 0.45 };

function scoreCandidate(c, user, mode, stats) {
  const watch = user.watches.filter((w) => c.text.toLowerCase().includes(w.term.toLowerCase()));
  // ---- gates
  if (c.categories.some((k) => user.blocked.has(k))) { stats.blocked++; return null; }
  if (c.ageH > mode.maxAgeH) { stats.stale++; return null; }
  if (c.isVideo && (user.depth === 'headlines' || !(c.tier <= 3 || (c.rep.e || 0) >= 20000))) { stats.low_trust++; return null; }
  const trust = clamp(Number(c.rep.tr) || publisherTrust(c.rep.s));
  if (!watch.length && ((c.tier >= 4 && c.n < 2) || (trust < 0.5 && c.n < 2))) { stats.low_trust++; return null; }
  const interestMatch = c.categories.some((k) => user.declaredSet.has(k) || user.roleCats.has(k));
  if (!watch.length && !interestMatch && c.categories.length && c.categories.every((k) => OPT_IN_CATEGORIES.has(k))) { stats.off_interest++; return null; }

  // ---- fit: interests (in the reader's own priority order), role, decisions, meaning-vector similarity
  let interest = 0;
  for (const k of c.categories) {
    const rank = user.declared.indexOf(k);
    if (rank >= 0) interest = Math.max(interest, 1 - Math.min(rank, 8) * 0.07);
    else if (user.roleCats.has(k)) interest = Math.max(interest, 0.55);
  }
  let decision = 0, decisionLabel = '';
  for (const id of user.decisions) {
    const d = DECISIONS[id];
    const s = clamp((c.categories.some((k) => d.cats.includes(k)) ? 0.5 : 0) + (d.rx.test(c.text) ? 0.6 : 0));
    if (s > decision) { decision = s; decisionLabel = d.label; }
  }
  const similarity = c.vector && user.vector ? 1 / (1 + Math.exp(-(cosine(c.vector, user.vector) - 0.35) * 8)) : null;
  const baseFit = similarity === null ? 0.65 * interest + 0.35 * decision : 0.45 * interest + 0.30 * similarity + 0.25 * decision;
  const fit = clamp(baseFit + industryBoost({ industry: user.industry }, c));
  const mustKnow = c.n >= 4 && c.tier <= 2;
  if (!watch.length && !mustKnow && fit < 0.12) { stats.off_interest++; return null; }

  // ---- impact, freshness, location, trust, watchlist, novelty, feedback
  const corroboration = clamp(Math.log2(c.n + 1) / 3);
  // "Breaking" must mean breaking: widely reported within the last 90 minutes, or confirmed by an official/wire source within 3 hours.
  // The same story a few hours later is "Developing". (It used to be 3 sources inside 6 hours, so most of a brief was "Breaking".)
  const breaking = (c.n >= 3 && c.ageH <= 1.5) || (c.tier === 1 && c.n >= 2 && c.ageH <= 3);
  const developing = !breaking && c.n >= 3 && c.ageH <= 6;
  const impact = clamp(0.45 * (TIER_WEIGHT[c.tier] || 0.45) + 0.40 * corroboration + (breaking ? 0.15 : developing ? 0.07 : 0) + (c.tier === 1 ? 0.1 : 0));
  const fresh = clamp(2 ** (-c.ageH / mode.halfLifeH) + (user.lastBriefAt && c.published > user.lastBriefAt ? 0.15 : 0));
  const place = user.places.find((p) => p.rx.test(c.text));
  const storyRegion = (c.rep.g || [])[0];
  const local = place ? place.weight : storyRegion === user.region ? 0.55 : !storyRegion ? 0.4 : 0.15;
  const novelty = user.recent.has(c.id) ? 0 : 1;
  const learned = clamp(Number(user.learned[c.categories[0]]) || 0, -1, 1);
  const w = mode.w;
  let score = w.fit * fit + w.impact * impact + w.fresh * fresh + w.local * local + w.trust * trust + w.watch * (watch.length ? 1 : 0) + w.novelty * novelty + w.learned * (0.5 + 0.5 * learned);
  if (c.isVideo) score *= 0.92;   // a video costs more of the reader's time

  const reasons = [];
  if (watch.length) reasons.push(`On your watchlist: ${watch.slice(0, 2).map((x) => x.term).join(', ')}`);
  if (place) reasons.push(`Mentions ${place.label}`);
  if (decisionLabel && decision >= 0.5) reasons.push(`Relevant to ${decisionLabel.toLowerCase()}`);
  else if (interest >= 0.55) reasons.push('Matches your interests');
  if (c.tier === 1) reasons.push('Official or wire source');
  else if (c.n >= 3) reasons.push(`${c.n} independent outlets`);
  if (c.ageH < 1) reasons.push('Under an hour old'); else if (c.ageH < 24) reasons.push(`${Math.round(c.ageH)}h old`);
  return { ...c, score, fit, impact, fresh, local, trust, watch, place, decisionLabel, decision, breaking, developing, reasons };
}

function whyForReader(c, user) {
  const tailored = c.note.role_impacts && typeof c.note.role_impacts === 'object' ? c.note.role_impacts[user.audience] : '';
  let text = String(tailored || c.note.why_it_matters || '').trim();
  if (!text && c.decisionLabel) text = `Could affect your ${c.decisionLabel.toLowerCase()} decisions.`;
  const lead = c.watch.length ? `On your watchlist (${c.watch[0].term}). ` : c.place ? `Mentions ${c.place.label}. ` : '';
  return clip(lead + text, 280);
}

const kindOf = (c, rank) => (c.watch.length ? 'watchlist' : c.place ? 'local' : c.breaking ? 'breaking' : c.developing ? 'developing' : c.tier === 1 ? 'official' : rank === 0 ? 'top' : 'context');
// How much is at stake for THIS reader: on their watchlist, close to a decision they make, or an official/wire story with real impact.
const stakesOf = (c) => (c.watch.length || c.decision >= 0.5 || (c.tier === 1 && c.impact >= 0.6) ? 'high' : c.impact >= 0.45 || c.decision >= 0.25 ? 'medium' : 'low');
const confidenceOf = (c) => (c.tier === 1 || c.n >= 3 ? 'confirmed' : c.n === 2 ? 'reported' : 'single');

// ---------- the brief ----------
export function composeBrief({ clusters = [], notes = new Map(), profile = {}, watchlist = [], recentlyShown = [], minutes = 15, mode = 'evening', now = Date.now(), filters = {} } = {}) {
  const budget = Math.round(clamp(Number(minutes) || 15, 3, 60) * 60);
  const modeConfig = MODES[mode] || MODES.evening;
  const user = buildUser(profile, watchlist, recentlyShown);
  const stats = { candidates: clusters.length, invalid: 0, blocked: 0, stale: 0, low_trust: 0, off_interest: 0, duplicates: 0, no_time: 0 };

  // 1 + 2: gates and scores
  const scored = [];
  for (const cluster of clusters) {
    const base = candidate(cluster, notes, user, now);
    if (!base) { stats.invalid++; continue; }
    const s = scoreCandidate(base, user, modeConfig, stats);
    if (s) scored.push(s);
  }
  scored.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));

  // The reader's own filters for this brief (not saved): only some threads, only confirmed stories, only their watchlist.
  // available_threads always counts the WHOLE scored pool, so the filter chips stay the same while a filter is on.
  const availableThreads = [];
  for (const c of scored) { const label = threadOf(c.categories); const t = availableThreads.find((x) => x.label === label) || availableThreads[availableThreads.push({ label, count: 0 }) - 1]; t.count++; }
  const wantThreads = new Set((Array.isArray(filters.threads) ? filters.threads : []).filter(Boolean));
  const kept = scored.filter((c) => (!wantThreads.size || wantThreads.has(threadOf(c.categories))) && (!filters.confirmed || c.n >= 2 || c.tier === 1) && (!filters.watch || c.watch.length));
  stats.filtered = scored.length - kept.length;

  // 3: collapse near-duplicates (same event reported in two clusters)
  const unique = [];
  for (const c of kept) {
    const same = unique.some((u) => (c.vector && u.vector && cosine(c.vector, u.vector) >= 0.92) || lower(u.headline).replace(/\W+/g, ' ') === lower(c.headline).replace(/\W+/g, ' '));
    if (same) stats.duplicates++; else unique.push(c);
  }

  // 4: pack the time budget
  const reserve = budget >= 600 ? 45 : 20;            // the "bottom line" at the top
  let remaining = budget - reserve;
  const maxItems = maxItemsFor(budget / 60);
  const picked = [];
  const pool = unique.map((c) => ({ ...c, why_it_matters: whyForReader(c, user) }));
  const seconds = (c) => readSeconds({ summary: c.summary, why_it_matters: c.why_it_matters, do_next: c.note.do_next, v: c.isVideo }, user.depth);
  // watchlist hits first (at most three, and only if they are worth the time)
  for (const c of pool.filter((x) => x.watch.length && x.score >= 0.25).slice(0, 3)) {
    const t = seconds(c);
    if (t <= remaining && picked.length < maxItems) { picked.push(c); remaining -= t; c.picked = true; }
  }
  const themeCount = new Map(), publisherCount = new Map();
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const c of picked) { bump(themeCount, threadOf(c.categories)); bump(publisherCount, lower(c.rep.s)); }
  while (picked.length < maxItems) {
    let best = null, bestValue = -Infinity;
    for (const c of pool) {
      if (c.picked) continue;
      const t = seconds(c);
      if (t > remaining) continue;
      const similarity = picked.reduce((m, p) => Math.max(m, c.vector && p.vector ? Math.max(0, cosine(c.vector, p.vector)) : 0), 0);
      const themePenalty = 0.04 * Math.max(0, (themeCount.get(threadOf(c.categories)) || 0) - 1);
      const publisherPenalty = 0.03 * (publisherCount.get(lower(c.rep.s)) || 0);
      const value = c.score - 0.22 * similarity - themePenalty - publisherPenalty;
      if (value > bestValue) { best = c; bestValue = value; }
    }
    if (!best || bestValue < 0.2) break;                // never pad the brief with weak items
    best.picked = true; picked.push(best); remaining -= seconds(best);
    bump(themeCount, threadOf(best.categories)); bump(publisherCount, lower(best.rep.s));
  }
  stats.no_time = pool.filter((c) => !c.picked && c.score >= 0.4).length;

  // 5: shape the answer
  const items = picked.map((c, index) => {
    const thread = threadOf(c.categories);
    const secs = readSeconds({ summary: c.summary, why_it_matters: c.why_it_matters, do_next: c.note.do_next, v: c.isVideo }, user.depth);
    return {
      ...c.rep, c: c.id, n: c.n, source_count: c.n, source_tier: c.tier,
      headline: c.headline, summary: c.summary, why_it_matters: c.why_it_matters, do_next: c.note.do_next || '',
      why_ranked_here: c.reasons.slice(0, 2).join(' · ') || `${c.n} source${c.n === 1 ? '' : 's'}; recent and not shown in your latest briefs.`,
      rank: index + 1, seconds: secs, thread, kind: kindOf(c, index), score: Math.round(c.score * 100),
      confirmed: c.n >= 2 || c.tier === 1, reasons: c.reasons.slice(0, 4),
      age_min: Math.round(c.ageH * 60), is_new: !user.recent.has(c.id), confidence: confidenceOf(c), stakes: stakesOf(c), outlets: c.outlets,
    };
  });
  const used = items.reduce((sum, i) => sum + i.seconds, 0) + (items.length ? reserve : 0);
  const threads = [];
  for (const item of items) {
    const t = threads.find((x) => x.label === item.thread) || threads[threads.push({ label: item.thread, count: 0, seconds: 0 }) - 1];
    t.count++; t.seconds += item.seconds;
  }
  return {
    mode, mode_label: modeConfig.label, minutes: budget / 60, audience: user.audience,
    bottom_line: items.slice(0, 3).map((i) => ({ thread: i.thread, text: clip(i.headline, 110), why: clip(i.why_it_matters, 150) })),
    items, threads, available_threads: availableThreads, filters: { threads: [...wantThreads], confirmed: !!filters.confirmed, watch: !!filters.watch },
    budget: { total_seconds: budget, used_seconds: Math.min(budget, used), spare_seconds: Math.max(0, budget - used), reserved_seconds: items.length ? reserve : 0 },
    cut: stats,
    later: pool.filter((c) => !c.picked).slice(0, 5).map((c) => ({ story_id: c.id, headline: clip(c.headline, 120), reason: 'Good, but there was no time left in this brief.' })),
  };
}
