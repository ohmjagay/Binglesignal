import { authUser, missingSupabaseConfig, supabaseRequest } from './supabase.js';
import { deliverEdition } from './delivery.js';
import { sanitizeStory } from './story-quality.js';
import { composeBrief, ROLE_TEMPLATES, ROLE_ALIASES, DECISIONS, MODES, modeForHour, BRIEF_MINUTES, US_STATES } from './ranking.js';
import { swrText, kvStream, kvJson, memoGet, memoSet } from './edge-cache.js';
import { allowAction } from './local-limit.js';
import { normalizeSlots, parseSlots, legacyFields, slotStatus, chooseSlot, safeZone } from './slots.js';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const VALID_WATCHLIST_KINDS = new Set(['company', 'keyword', 'regulator', 'person']);

async function rows(env, path, init) {
  const response = await supabaseRequest(env, path, init);
  if (!response.ok) throw new Error(`Briefing storage request failed (${response.status})`);
  const body = await response.text();
  return body ? JSON.parse(body) : [];
}

async function activePlan(env, userId) {
  const subscriptions = await rows(env,
    `/rest/v1/subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=plan,status,trial_ends_at,current_period_end&limit=1`);
  const subscription = subscriptions[0];
  if (!subscription || !['lite', 'pro'].includes(subscription.plan)) return null;
  const now = Date.now();
  const end = Date.parse(subscription.current_period_end || subscription.trial_ends_at);
  const active = subscription.status === 'trialing' ? Date.parse(subscription.trial_ends_at) > now
    : subscription.status === 'active' ? !subscription.current_period_end || end + 2 * 864e5 > now
    : subscription.status === 'past_due' ? end + 3 * 864e5 > now
    : subscription.status === 'canceled' ? !!subscription.current_period_end && end > now : false;
  return active ? subscription.plan : null;
}


// Migration 016 adds the Featured 15 Minutes profile columns. Until it has been run in Supabase, fall back to the original columns so
// nothing that worked before (profile page, daily editions) can break because of deployment order.
const PROFILE_BASE = 'role,industry,region,timezone,delivery_time,delivery_channel,brief_length,interests,blocked_topics,muted_sources,learned_weights';
const PROFILE_NEW = 'city,state,sector,decisions,depth,cadence,never_show,last_brief_at';
async function profileRows(env, filter, extra = '') {
  try {
    return await rows(env, `/rest/v1/user_profile_v2?${filter}&select=${extra}${PROFILE_BASE},${PROFILE_NEW}`);
  } catch (error) {
    console.warn('profile: new columns unavailable (run supabase/016_featured_15.sql):', error?.message);
    return await rows(env, `/rest/v1/user_profile_v2?${filter}&select=${extra}${PROFILE_BASE}`);
  }
}
const US_STATE_VALUES = new Set(Object.keys(US_STATES));
const STATE_FROM_NAME = Object.fromEntries(Object.entries(US_STATES).map(([abbr, name]) => [name.toLowerCase(), abbr]));
const normalState = (value) => { const v = String(value || '').trim(); return v.length === 2 ? v.toUpperCase() : (STATE_FROM_NAME[v.toLowerCase()] || ''); };

async function requireReader(req, env) {
  const user = await authUser(req, env);
  if (!user) return { response: json({ error: 'login required' }, 401) };
  const plan = await activePlan(env, user.id);
  if (!plan) return { response: json({ error: 'An active Lite or Pro plan is required' }, 403) };
  return { user, plan };
}

function inFilter(ids) {
  return `in.(${ids.map((id) => encodeURIComponent(id)).join(',')})`;
}

const NOTE_COLUMNS = 'story_id,headline,summary,why_it_matters,do_next,category,entities,confidence,source_count,sources,role_impacts';
const POOL_NOTE_COLUMNS = 'story_id,headline,summary,why_it_matters,do_next'; // all the browser shows; skips the heavy sources/entities lists

async function notesForStories(env, ids, columns = NOTE_COLUMNS) {
  if (!ids.length) return new Map();
  const groups = [];
  for (let offset = 0; offset < ids.length; offset += 200) {
    groups.push(ids.slice(offset, offset + 200));
  }
  const fetchAll = (cols) => Promise.all(groups.map((group) => rows(env, `/rest/v1/story_notes?story_id=${inFilter(group)}&select=${cols}`)));
  let pages;
  try { pages = await fetchAll(columns); } catch (error) {
    // role_impacts exists only after supabase/016_featured_15.sql: until then read the original columns so nothing else breaks.
    if (!columns.includes('role_impacts')) throw error;
    console.warn('notes: role_impacts column unavailable (run supabase/016_featured_15.sql)');
    pages = await fetchAll(columns.replace(',role_impacts', ''));
  }
  return new Map(pages.flat().map((note) => [note.story_id, note]));
}

// ---------- /api/pool: small, cached, identical for every reader of a plan ----------
// The browser ranks the pool itself and shows at most ~200 stories and ~30 videos, so it never needs thousands of rows.
// Before this change one request pulled up to 4,000 rows (30-80 MB) out of Supabase and sent up to 3,000 stories, each with its
// own 384-number "meaning vector", to the browser (20+ MB): that exceeds a Worker's 128 MB memory and its CPU limit.
// Now: a few hundred stories, each group's vector is sent ONCE in `vectors` (rounded to 3 decimals), and the finished answer is
// kept in Cloudflare's edge cache for 30 minutes (the briefing only changes every 6 hours), so most visitors cost nothing and
// never touch Supabase: this also protects the free Supabase data-transfer allowance.
// rows/videoRows are how many story groups one rebuild reads from Supabase. They were 1000/250 (about 7 MB per rebuild per Cloudflare location) and the cache lived
// 30 minutes; with the free 5 GB Supabase allowance that does not survive a global launch. Now fewer rows, a 90-minute cache, a stale copy that outlives it and
// (once the KV namespace exists) a copy published by the ingest job, so readers do not touch Supabase for content at all.
export const POOL_LIMITS = { rows: 700, videoRows: 150, articles: 1200, videos: 300, cacheSeconds: 5400 };
const roundVector = (vector) => vector.map((x) => Math.round(Number(x) * 1000) / 1000);

async function leanPoolRows(env, now = new Date(), limits = POOL_LIMITS) {
  const base = `/rest/v1/story_clusters?select=story_id,stories,embedding,source_tier,source_count,published_at,expires_at&expires_at=gt.${encodeURIComponent(now.toISOString())}&order=published_at.desc`;
  const [recent, videos] = await Promise.all([
    rows(env, `${base}&limit=${limits.rows}`),
    // Videos are fetched on their own so a flood of fresh articles can never push them out of WATCH.
    // If Supabase ever rejects this filter, READ keeps working and WATCH falls back to the videos found in the newest rows.
    rows(env, `${base}&stories->0->>v=eq.1&limit=${limits.videoRows}`)
      .catch((error) => { console.warn('pool: separate video query skipped:', error?.message); return []; }),
  ]);
  const byId = new Map();
  for (const row of [...recent, ...videos]) if (row?.story_id && !byId.has(row.story_id)) byId.set(row.story_id, row);
  return [...byId.values()].sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
}

export function leanPool(clusterRows, notes) {
  const items = [], vectors = {};
  let articles = 0, videos = 0;
  for (const cluster of clusterRows) {
    if (articles >= POOL_LIMITS.articles && videos >= POOL_LIMITS.videos) break;
    const note = notes.get(cluster.story_id) || {};
    for (const saved of Array.isArray(cluster.stories) ? cluster.stories : []) {
      const story = sanitizeStory(saved);       // shopping/junk removed, real country, one headline style: also for stories saved before these rules existed
      if (!story) continue;
      const isVideo = !!story.v;
      if (isVideo ? videos >= POOL_LIMITS.videos : articles >= POOL_LIMITS.articles) continue;
      const { embedding: _copy, ...fields } = story; // older rows keep a copy of the vector inside every story: never forward it
      items.push({
        ...fields,
        c: cluster.story_id,
        n: cluster.source_count,
        source_tier: cluster.source_tier,
        headline: note.headline || story.t,
        summary: note.summary || '',
        why_it_matters: note.why_it_matters || '',
        do_next: note.do_next || '',
      });
      if (isVideo) videos++; else articles++;
      if (!vectors[cluster.story_id] && Array.isArray(cluster.embedding) && cluster.embedding.length) {
        vectors[cluster.story_id] = roundVector(cluster.embedding);
      }
    }
  }
  return { items, vectors };
}

// The finished /api/pool answer. Exported so scripts/publish-artifacts.mjs can build exactly the same text and publish it to Workers KV.
export async function buildPoolBody(env, plan = 'lite') {
  const clusters = await leanPoolRows(env);
  const notes = await notesForStories(env, clusters.map((story) => story.story_id), POOL_NOTE_COLUMNS);
  const { items, vectors } = leanPool(clusters, notes);
  // An empty pool is never kept, so the first good refresh shows up immediately.
  return { body: JSON.stringify({ plan, gen: Math.floor(Date.now() / 1000), items, vectors }), cache: items.length > 0 };
}

async function servePool(req, env, plan, ctx) {
  const privateHeaders = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };
  const published = await kvStream(env, `pool:${plan}`);
  if (published) return new Response(published, { headers: privateHeaders });
  try {
    const body = await swrText(req, ctx, `pool/v3/${plan}`, POOL_LIMITS.cacheSeconds, () => buildPoolBody(env, plan));
    return new Response(body, { headers: privateHeaders });
  } catch (error) {
    console.error('pool: could not build the story pool:', error?.message || error);
    return json({ error: 'Your briefing is refreshing. Please try again in a minute.' }, 503);
  }
}

const hourIn = (zone, now) => {
  try { return Number(new Intl.DateTimeFormat('en-US', { hour: '2-digit', hourCycle: 'h23', timeZone: zone || 'UTC' }).format(now)); } catch { return 7; }
};

// Used by the scheduled edition job (the email / Telegram / app edition). The real work is in ranking.js.
export function rankEdition(stories, notes, profile, watchlist, recentlyShown, plan, now = Date.now()) {
  const minutes = [5, 10, 15].includes(profile?.brief_length) ? profile.brief_length : 10;
  const brief = composeBrief({
    clusters: stories, notes, profile: profile || {}, watchlist, recentlyShown, minutes,
    mode: modeForHour(hourIn(profile?.timezone, now)), now,
  });
  return {
    items: brief.items,
    safely_ignore: brief.later.slice(0, plan === 'pro' ? 5 : 3).map((x) => ({ story_id: x.story_id, headline: x.headline, reason: x.reason })),
    brief,
  };
}


// ---------- /api/brief: the Featured 15 Minutes brief, composed for this reader right now ----------
// The expensive part (reading the story pool from Supabase) is shared: it is cached at the edge for 10 minutes for everyone, so a
// brief costs one cheap in-memory ranking per request. No account data is sent anywhere except Supabase, and no AI call is made here.
const BRIEF_POOL_SECONDS = 1800;     // edge cache; the stale copy outlives it, and the ingest job can publish a fresh one to KV
const BRIEF_MEMO_SECONDS = 120;      // parsed copy kept inside this Worker instance: megabytes of JSON are parsed once, not once per visitor
const BRIEF_POOL = { rows: 400, videoRows: 60 };   // the brief only needs the best recent groups; the READ pool keeps the long tail

async function poolForBrief(env, now = new Date()) {
  const clusters = await leanPoolRows(env, now, BRIEF_POOL);
  const notes = await notesForStories(env, clusters.map((story) => story.story_id));
  // Vectors are rounded to 3 decimals (the same as the READ pool): ranking is unchanged, the data is about half the size.
  return { clusters: clusters.map((c) => (Array.isArray(c.embedding) ? { ...c, embedding: roundVector(c.embedding) } : c)), notes };
}

// The finished brief pool as text. Exported for scripts/publish-artifacts.mjs.
export async function buildBriefPoolBody(env, now = new Date()) {
  const pool = await poolForBrief(env, now);
  return { body: JSON.stringify({ clusters: pool.clusters, notes: [...pool.notes] }), cache: pool.clusters.length > 0 };
}

async function loadBriefPool(req, env, ctx, now) {
  const hot = memoGet('brief-pool');
  if (hot) return hot;
  let parsed = await kvJson(env, 'briefpool');
  if (!parsed?.clusters?.length) {
    const text = await swrText(req, ctx, 'brief-pool/v2', BRIEF_POOL_SECONDS, () => buildBriefPoolBody(env, now));
    parsed = JSON.parse(text);
  }
  return memoSet('brief-pool', { clusters: parsed.clusters, notes: new Map(parsed.notes) }, BRIEF_MEMO_SECONDS);
}

// The saved morning/evening times live in their own column (supabase/018_brief_slots.sql). Until that file has been run this quietly returns null and the defaults apply.
async function loadSlotsRaw(env, uid) {
  try { const r = await rows(env, `/rest/v1/user_profile_v2?user_id=eq.${uid}&select=brief_slots&limit=1`); return r?.[0]?.brief_slots || null; } catch { return null; }
}

async function serveBrief(req, env, context, url, ctx) {
  const now = new Date();
  const uid = encodeURIComponent(context.user.id);
  let pool, profiles, watchlist, feedback, previous, rawSlots;
  try {
    [pool, profiles, watchlist, feedback, previous, rawSlots] = await Promise.all([
      loadBriefPool(req, env, ctx, now),
      profileRows(env, `user_id=eq.${uid}&limit=1`),
      rows(env, `/rest/v1/watchlists?user_id=eq.${uid}&select=kind,term&limit=50`),
      rows(env, `/rest/v1/feedback?user_id=eq.${uid}&created_at=gte.${encodeURIComponent(new Date(now.getTime() - 3 * 864e5).toISOString())}&select=story_id,signal,source&limit=500`),
      rows(env, `/rest/v1/editions?user_id=eq.${uid}&created_at=gte.${encodeURIComponent(new Date(now.getTime() - 3 * 864e5).toISOString())}&select=items&limit=20`),
      loadSlotsRaw(env, uid),
    ]);
  } catch (error) {
    console.error('brief: could not load data:', error?.message || error);
    return json({ error: 'Your brief is refreshing. Please try again in a minute.' }, 503);
  }
  const profile = profiles[0] || { role: 'other', region: 'US', timezone: 'America/New_York' };
  const hidden = new Set(feedback.filter((f) => ['dislike', 'less_like', 'skip'].includes(f.signal)).map((f) => f.story_id));
  const mutedSources = feedback.filter((f) => f.signal === 'mute_source' && f.source).map((f) => f.source);
  const requestedMode = url.searchParams.get('mode');
  // Morning / evening briefs: "slot=auto" is the latest brief that has already arrived today, "slot=morning|evening" a specific one, no slot (or "now") a live brief.
  // A slot brief is built as of that exact moment in the person's own time zone, so it does not change during the day.
  const zone = safeZone(profile.timezone);
  const slotList = slotStatus(normalizeSlots(rawSlots, profile), zone, now.getTime());
  const chosen = chooseSlot(slotList, url.searchParams.get('slot'));
  const complete = !!((profile.city || profile.state) && (profile.decisions || []).length);
  const slotsOut = slotList.map((x) => ({ name: x.name, on: x.on, time: x.time, minutes: x.minutes, state: x.state, at: new Date(x.at).toISOString(), next_at: new Date(x.next_at).toISOString() }));
  const slotInfo = chosen ? { name: chosen.name, time: chosen.time, minutes: chosen.minutes, at: new Date(chosen.at).toISOString(), state: chosen.state } : { name: 'now' };
  if (chosen && chosen.state === 'upcoming' && url.searchParams.get('preview') !== '1') {
    return json({ brief: null, pending: true, slot: slotInfo, slots: slotsOut, timezone: zone, setup_complete: complete, generated_at: now.toISOString() });
  }
  const wanted = Number(url.searchParams.get('minutes') || chosen?.minutes || 15);
  const minutes = BRIEF_MINUTES.includes(wanted) ? wanted : 15;
  const asOf = chosen && chosen.state === 'ready' ? chosen.at : now.getTime();
  const mode = chosen ? chosen.name : MODES[requestedMode] ? requestedMode : modeForHour(hourIn(profile.timezone, now.getTime()));
  const brief = composeBrief({
    clusters: pool.clusters.filter((c) => !hidden.has(c.story_id) && (!c.published_at || Date.parse(c.published_at) <= asOf)), notes: pool.notes,
    profile: { ...profile, muted_sources: [...(profile.muted_sources || []), ...mutedSources] },
    watchlist, recentlyShown: previous.flatMap((e) => (e.items || []).map((i) => i.story_id)).filter(Boolean),
    minutes, mode, now: asOf,
    filters: {
      threads: (url.searchParams.get('threads') || '').split('|').map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 6),
      confirmed: url.searchParams.get('confirmed') === '1', watch: url.searchParams.get('watch') === '1',
    },
  });
  return json({ brief, slot: slotInfo, slots: slotsOut, timezone: zone, setup_complete: complete, generated_at: now.toISOString() });
}

const WRITE_LIMITS = { '/api/feedback': 90, '/api/watchlist': 20, '/api/profile': 15, '/api/brief/event': 40, '/api/edition/event': 20, '/api/usage': 120 };

// ---------- /api/usage: which features are used (counters, not logs) ----------
// One row per person, day, feature and action (see supabase/017_launch_hardening.sql), so a thousand people cost a few thousand tiny rows, not millions.
export const USAGE_FEATURES = ['brief', 'read', 'watch', 'settings', 'account', 'home'];
export const USAGE_ACTIONS = ['open', 'item_done', 'item_skipped', 'item_undone', 'brief_completed', 'original_opened', 'focus_started', 'listen_started', 'filter_used',
  'length_changed', 'like', 'not_useful', 'save', 'hide', 'play', 'search', 'settings_changed', 'paywall_seen', 'checkout_started'];
let usageWarned = false;
async function recordUsage(req, env, context) {
  let body;
  try { body = await req.json(); } catch { return json({ error: 'invalid JSON body' }, 400); }
  // One request can carry a whole visit's counters: { events: [{ feature, action, n }, ...] } (at most 10). The single form { feature, action } still works.
  const list = Array.isArray(body?.events) ? body.events.slice(0, 10) : [body];
  const clean = [];
  for (const e of list) {
    if (!USAGE_FEATURES.includes(e?.feature) || !USAGE_ACTIONS.includes(e?.action)) return json({ error: 'unknown feature or action' }, 400);
    clean.push({ feature: e.feature, action: e.action, n: Math.max(1, Math.min(500, Math.floor(Number(e.n) || 1))) });
  }
  if (!clean.length) return json({ error: 'nothing to record' }, 400);
  try {
    await Promise.all(clean.map((e) => rows(env, '/rest/v1/rpc/bump_usage', { method: 'POST',
      body: JSON.stringify({ p_user_id: context.user.id, p_feature: e.feature, p_action: e.action, p_n: e.n }) })));
  } catch (error) {
    // The counters need supabase/017_launch_hardening.sql. Until it has been run, usage pings are quietly dropped: nothing else depends on them.
    if (!usageWarned) { usageWarned = true; console.warn('usage: bump_usage is unavailable (run supabase/017_launch_hardening.sql):', error?.message || error); }
    return json({ ok: true, recorded: false });
  }
  return json({ ok: true, recorded: true });
}

export async function handleBriefingRequest(req, env, ctx) {
  const url = new URL(req.url);
  const missing = missingSupabaseConfig(env);
  if (missing.length) {
    // Shown in Cloudflare logs instead of an anonymous crash. Fix: add these as Secrets on the Worker (docs/FIX-2026-11-11.md).
    console.error(`BingleSignal Worker setup problem: missing or invalid ${missing.join(', ')}`);
    return json({ error: 'The briefing service is being set up. Please try again in a few minutes.' }, 503);
  }
  const context = await requireReader(req, env);
  if (context.response) return context.response;
  // Best-effort per-person limit on everything that writes, so a script on a free-trial account cannot fill the database.
  if (req.method !== 'GET' && !allowAction(`${context.user.id}:${url.pathname}`, WRITE_LIMITS[url.pathname] || 60)) {
    return json({ error: 'Too many requests. Please slow down for a minute.' }, 429);
  }
  if (url.pathname === '/api/pool' && req.method === 'GET') return await servePool(req, env, context.plan, ctx);
  if (url.pathname === '/api/usage' && req.method === 'POST') return await recordUsage(req, env, context);
  if (url.pathname === '/api/edition/latest' && req.method === 'GET') {
    const editions = await rows(env,
      `/rest/v1/editions?user_id=eq.${encodeURIComponent(context.user.id)}&select=slot_key,kind,plan,local_date,local_slot,items,safely_ignore,created_at,opened_at&order=created_at.desc&limit=1`);
    const edition = editions[0] || null;
    if (edition && !edition.opened_at) {
      await rows(env, '/rest/v1/rpc/record_edition_event', {
        method: 'POST',
        body: JSON.stringify({ p_user_id: context.user.id, p_slot_key: edition.slot_key, p_event_name: 'edition_opened' }),
      });
      edition.opened_at = new Date().toISOString();
    }
    return json({ edition });
  }
  if (url.pathname === '/api/edition/event' && req.method === 'POST') {
    let body;
    try { body = await req.json(); } catch { return json({ error: 'invalid JSON body' }, 400); }
    if (typeof body?.slot_key !== 'string' || body.slot_key.length > 160 || body.event_name !== 'edition_completed') {
      return json({ error: 'invalid edition event' }, 400);
    }
    const recorded = await rows(env, '/rest/v1/rpc/record_edition_event', {
      method: 'POST',
      body: JSON.stringify({
        p_user_id: context.user.id,
        p_slot_key: body.slot_key,
        p_event_name: body.event_name,
      }),
    });
    return json({ ok: true, recorded: recorded === true });
  }
  if (url.pathname === '/api/metrics' && req.method === 'GET') {
    const metrics = await rows(env,
      `/rest/v1/user_metrics?user_id=eq.${encodeURIComponent(context.user.id)}&select=completed_editions,time_saved_minutes&limit=1`);
    return json({ metrics: metrics[0] || { completed_editions: 0, time_saved_minutes: 0 } });
  }
  if (url.pathname === '/api/profile' && req.method === 'GET') {
    const uidp = encodeURIComponent(context.user.id);
    const [profiles, rawSlots] = await Promise.all([profileRows(env, `user_id=eq.${uidp}&limit=1`), loadSlotsRaw(env, uidp)]);
    return json({ profile: ((p) => ({ ...p, brief_slots: normalizeSlots(rawSlots, p) }))(profiles[0] || {
      role: 'other', industry: '', region: 'US', timezone: 'America/New_York', delivery_time: '07:00',
      delivery_channel: 'app', brief_length: 10, interests: [], blocked_topics: [], muted_sources: [],
      city: '', state: '', sector: '', decisions: [], depth: 'balanced', cadence: ['morning', 'evening'], never_show: [],
    }) });
  }
  if (url.pathname === '/api/profile' && req.method === 'PUT') {
    let body;
    try { body = await req.json(); } catch { return json({ error: 'invalid JSON body' }, 400); }
    const roles = new Set([...Object.keys(ROLE_TEMPLATES), ...Object.keys(ROLE_ALIASES)]);
    const time = String(body?.delivery_time || '').replace(/^(\d{2}:\d{2}):\d{2}$/, '$1');   // the database returns 07:00:00; the rule wants 07:00
    const interests = body?.interests;
    const blockedTopics = body?.blocked_topics;
    const mutedSources = body?.muted_sources;
    let timezoneValid = false;
    try { new Intl.DateTimeFormat('en', { timeZone: body?.timezone }).format(); timezoneValid = true; } catch {}
    if (!body || !roles.has(body.role) || typeof body.industry !== 'string' || body.industry.length > 80 ||
        !/^(US|EU|GL|[A-Z]{2})$/.test(body.region) || !timezoneValid ||
        !/^([01]\d|2[0-3]):(00|15|30|45)$/.test(time) ||
        !['app', 'email', 'telegram'].includes(body.delivery_channel) ||
        ![5, 10, 15].includes(body.brief_length) ||
        !Array.isArray(interests) || interests.length > 20 || interests.some(value => typeof value !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(value)) ||
        !Array.isArray(blockedTopics) || blockedTopics.length > 30 || blockedTopics.some(value => typeof value !== 'string' || value.length > 80) ||
        !Array.isArray(mutedSources) || mutedSources.length > 50 || mutedSources.some(value => typeof value !== 'string' || value.length > 120)) {
      return json({ error: 'invalid briefing profile' }, 400);
    }
    // Featured 15 Minutes fields are optional here (the older profile form does not send them); when present they are strictly validated.
    const extra = {};
    if (body.city !== undefined) { const city = typeof body.city === 'string' ? body.city.trim().replace(/\s+/g, ' ') : null; if (city === null || city.length > 60 || (city && !/^[\p{L}\p{M}][\p{L}\p{M}.'’ -]*$/u.test(city))) return json({ error: 'invalid city' }, 400); extra.city = city; }
    if (body.state !== undefined) { const st = body.state === '' ? '' : normalState(body.state); if (body.state !== '' && !US_STATE_VALUES.has(st)) return json({ error: 'invalid state' }, 400); extra.state = st; }
    if (body.sector !== undefined) { if (typeof body.sector !== 'string' || body.sector.length > 80) return json({ error: 'invalid sector' }, 400); extra.sector = body.sector.trim(); }
    if (body.decisions !== undefined) { if (!Array.isArray(body.decisions) || body.decisions.length > 7 || body.decisions.some((d) => !DECISIONS[d])) return json({ error: 'invalid decisions' }, 400); extra.decisions = [...new Set(body.decisions)]; }
    if (body.depth !== undefined) { if (!['headlines', 'balanced', 'context'].includes(body.depth)) return json({ error: 'invalid depth' }, 400); extra.depth = body.depth; }
    if (body.cadence !== undefined) { if (!Array.isArray(body.cadence) || body.cadence.length > 4 || body.cadence.some((c) => !MODES[c])) return json({ error: 'invalid cadence' }, 400); extra.cadence = [...new Set(body.cadence)]; }
    if (body.never_show !== undefined) { if (!Array.isArray(body.never_show) || body.never_show.length > 30 || body.never_show.some((v) => typeof v !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(v))) return json({ error: 'invalid never_show' }, 400); extra.never_show = [...new Set(body.never_show)]; }
    // Morning / evening brief times (optional for older clients; strictly validated when present).
    let slots = null;
    if (body.brief_slots !== undefined) { slots = parseSlots(body.brief_slots); if (!slots) return json({ error: 'invalid brief_slots' }, 400); extra.cadence = legacyFields(slots).cadence; }
    const saveProfile = (withSlots) => rows(env, '/rest/v1/user_profile_v2?on_conflict=user_id', {
      method: 'POST',
      headers: { prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({
        user_id: context.user.id,
        ...(withSlots && slots ? { brief_slots: slots } : {}),
        role: ROLE_ALIASES[body.role] || body.role,
        industry: body.industry.trim(),
        region: body.region,
        timezone: body.timezone,
        delivery_time: time,
        delivery_channel: body.delivery_channel,
        brief_length: body.brief_length,
        interests: [...new Set(interests)],
        blocked_topics: [...new Set(blockedTopics.map(value => value.trim()).filter(Boolean))],
        muted_sources: [...new Set(mutedSources.map(value => value.trim()).filter(Boolean))],
        ...extra,
        updated_at: new Date().toISOString(),
      }),
    });
    let profile, slotsSaved = !!slots;
    try { [profile] = await saveProfile(true); } catch (error) {
      if (!slots) throw error;
      [profile] = await saveProfile(false); slotsSaved = false;   // supabase/018_brief_slots.sql has not been run yet: everything else is still saved
    }
    return json({ profile: profile && slots ? { ...profile, brief_slots: slots } : profile, slots_saved: slotsSaved });
  }
  if (url.pathname === '/api/brief' && req.method === 'GET') return await serveBrief(req, env, context, url, ctx);
  if (url.pathname === '/api/brief/event' && req.method === 'POST') {
    let body;
    try { body = await req.json(); } catch { return json({ error: 'invalid JSON body' }, 400); }
    const minutesUsed = Number(body?.minutes_used), done = Number(body?.items_done);
    if (body?.event_name !== 'brief_completed' || !(minutesUsed >= 0 && minutesUsed <= 120) || !(Number.isInteger(done) && done >= 0 && done <= 30)) return json({ error: 'invalid brief event' }, 400);
    await rows(env, '/rest/v1/events', { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ user_id: context.user.id, name: 'brief_completed', props: { minutes_used: Math.round(minutesUsed * 10) / 10, items_done: done } }) });
    // "New since your last brief" depends on this stamp; it is best-effort and silently skipped before migration 016 is run.
    await rows(env, `/rest/v1/user_profile_v2?user_id=eq.${encodeURIComponent(context.user.id)}`, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ last_brief_at: new Date().toISOString() }) }).catch(() => {});
    return json({ ok: true });
  }
  if (url.pathname === '/api/watchlist' && req.method === 'GET') {
    const watchlist = await rows(env,
      `/rest/v1/watchlists?user_id=eq.${encodeURIComponent(context.user.id)}&select=id,kind,term,created_at&order=created_at.desc&limit=50`);
    return json({ watchlist, limit: context.plan === 'pro' ? 50 : 10 });
  }
  if (url.pathname === '/api/watchlist' && req.method === 'POST') {
    let body;
    try { body = await req.json(); } catch { return json({ error: 'invalid JSON body' }, 400); }
    if (!VALID_WATCHLIST_KINDS.has(body?.kind) || typeof body.term !== 'string' ||
        body.term.trim().length < 2 || body.term.trim().length > 80) return json({ error: 'invalid watchlist entry' }, 400);
    const existing = await rows(env,
      `/rest/v1/watchlists?user_id=eq.${encodeURIComponent(context.user.id)}&select=id&limit=50`);
    const limit = context.plan === 'pro' ? 50 : 10;
    if (existing.length >= limit) return json({ error: `Your plan supports up to ${limit} watchlist entries` }, 409);
    const [entry] = await rows(env, '/rest/v1/watchlists?on_conflict=user_id,kind,term', {
      method: 'POST',
      headers: { prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({ user_id: context.user.id, kind: body.kind, term: body.term.trim() }),
    });
    return json({ watchlist: entry || null });
  }
  if (url.pathname === '/api/watchlist' && req.method === 'DELETE') {
    const id = url.searchParams.get('id') || '';
    if (!/^\d{1,20}$/.test(id)) return json({ error: 'invalid watchlist id' }, 400);
    await rows(env,
      `/rest/v1/watchlists?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(context.user.id)}`,
      { method: 'DELETE', headers: { prefer: 'return=minimal' } });
    return json({ ok: true });
  }
  if (url.pathname === '/api/feedback' && req.method === 'POST') {
    let body;
    try { body = await req.json(); } catch { return json({ error: 'invalid JSON body' }, 400); }
    const validSignals = new Set(['like', 'dislike', 'less_like', 'mute_source', 'open', 'dwell', 'save', 'share', 'skip']);
    if (!body || typeof body.story_id !== 'string' || !/^[a-z0-9]{1,32}$/i.test(body.story_id) ||
        !validSignals.has(body.signal) ||
        body.signal === 'mute_source' && (typeof body.source !== 'string' || body.source.trim().length < 1 || body.source.length > 120)) {
      return json({ error: 'invalid feedback' }, 400);
    }
    await rows(env, '/rest/v1/feedback?on_conflict=user_id,story_id,signal', {
      method: 'POST',
      headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        user_id: context.user.id,
        story_id: body.story_id,
        signal: body.signal,
        source: body.signal === 'mute_source' ? body.source.trim() : null,
      }),
    });
    await rows(env, '/rest/v1/events', {
      method: 'POST',
      headers: { prefer: 'return=minimal' },
      body: JSON.stringify({
        user_id: context.user.id,
        name: 'feedback',
        props: { signal: body.signal },
      }),
    });
    return json({ ok: true });
  }
  return json({ error: 'not found' }, 404);
}

// Scale fix (15 Nov 2026): this job runs every 15 minutes, so it must not pull up to 4,000 rows with their 384-number vectors each time.
// It now uses the same lean loader as /api/pool (about 1,250 rows) and is loaded ONCE per run, not once per batch of users.
async function poolForEditions(env, now = new Date()) {
  const clusters = await leanPoolRows(env, now);
  const notes = await notesForStories(env, clusters.map((story) => story.story_id));
  return { clusters, notes };
}

const EDITION_CHUNK = 100; // users composed per batch (keeps each Supabase request small)

export async function handleEditionSchedule(env, now = new Date()) {
  const slots = await rows(env, '/rest/v1/rpc/claim_due_edition_slots', {
    method: 'POST',
    body: JSON.stringify({ p_now: now.toISOString() }),
  });
  if (!slots.length) return;
  // Everybody who shares a delivery time (the default is 07:00 for all new accounts) is due in the SAME 15-minute window.
  // Before this fix only the first 100 were composed and the rest never got that day's edition.
  const pool = await poolForEditions(env, now);
  let failedChunks = 0;
  for (let start = 0; start < slots.length; start += EDITION_CHUNK) {
    try {
      await composeEditionChunk(env, slots.slice(start, start + EDITION_CHUNK), pool, now);
    } catch (error) {
      failedChunks++; // one bad batch must not stop the others
      console.error('briefing edition batch failed', { first_user_index: start, message: String(error?.message || error).slice(0, 200) });
    }
  }
  if (failedChunks) throw new Error(`${failedChunks} edition batch(es) failed; see the log lines above`);
}

async function composeEditionChunk(env, due, pool, now) {
  const userIds = [...new Set(due.map((slot) => slot.user_id))];
  const filter = inFilter(userIds);
  const [profiles, watchlist, feedback, previous] = await Promise.all([
    profileRows(env, `user_id=${filter}`, 'user_id,'),
    rows(env, `/rest/v1/watchlists?user_id=${filter}&select=user_id,kind,term`),
    rows(env, `/rest/v1/feedback?user_id=${filter}&created_at=gte.${encodeURIComponent(new Date(now.getTime() - 3 * 864e5).toISOString())}&select=user_id,story_id,signal,source`),
    rows(env, `/rest/v1/editions?user_id=${filter}&created_at=gte.${encodeURIComponent(new Date(now.getTime() - 3 * 864e5).toISOString())}&select=user_id,items&limit=1000`),
  ]);
  const profilesByUser = new Map(profiles.map((profile) => [profile.user_id, profile]));
  const watchesByUser = new Map(), feedbackByUser = new Map(), recentByUser = new Map();
  for (const entry of watchlist) watchesByUser.set(entry.user_id, [...(watchesByUser.get(entry.user_id) || []), entry]);
  for (const entry of feedback) feedbackByUser.set(entry.user_id, [...(feedbackByUser.get(entry.user_id) || []), entry]);
  for (const edition of previous) {
    const ids = (edition.items || []).map((item) => item.story_id).filter(Boolean);
    recentByUser.set(edition.user_id, [...(recentByUser.get(edition.user_id) || []), ...ids]);
  }
  const upserts = due.map((slot) => {
    const userProfile = profilesByUser.get(slot.user_id) || {};
    const feedbackRows = feedbackByUser.get(slot.user_id) || [];
    const blockedIds = new Set(feedbackRows.filter((item) => ['dislike', 'less_like', 'skip'].includes(item.signal)).map((item) => item.story_id));
    const mutedSources = feedbackRows.filter((item) => item.signal === 'mute_source' && item.source).map((item) => item.source);
    const ranked = rankEdition(pool.clusters.filter((story) => !blockedIds.has(story.story_id)), pool.notes,
      { ...userProfile, muted_sources: [...(userProfile.muted_sources || []), ...mutedSources] },
      watchesByUser.get(slot.user_id) || [], recentByUser.get(slot.user_id) || [], slot.plan, now.getTime());
    const items = ranked.items;
    return {
      slot_key: slot.slot_key,
      user_id: slot.user_id,
      kind: 'daily',
      plan: slot.plan,
      local_date: slot.local_date,
      local_slot: slot.local_slot,
      items: items.slice(0, slot.plan === 'pro' ? 15 : 10).map((item) => ({
        story_id: item.c,
        item,
        why_it_matters: item.why_it_matters,
        why_ranked_here: item.why_ranked_here,
        do_next: item.do_next,
      })),
      safely_ignore: ranked.safely_ignore,
    };
  });
  await rows(env, '/rest/v1/editions?on_conflict=slot_key', {
    method: 'POST',
    headers: { prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify(upserts),
  });
  console.log('briefing editions composed', upserts.length);
  let sent = 0, failed = 0;
  for (const edition of upserts) {
    const profile = profilesByUser.get(edition.user_id);
    if (!profile || !['email', 'telegram'].includes(profile.delivery_channel)) continue;
    try {
      const result = await deliverEdition(env, profile, edition);
      if (result.status === 'sent') sent++;
    } catch (error) {
      failed++;
      console.warn('briefing delivery failed', {
        channel: profile.delivery_channel,
        status_code: error.statusCode || 500,
      });
    }
  }
  if (sent || failed) console.log('briefing deliveries completed', { sent, failed });
}
