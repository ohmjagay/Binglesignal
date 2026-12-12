// Shared caching helpers for the Worker. The goal: a busy day must never turn into a Supabase or Worker-CPU problem.
//
//  swrText   A fresh copy lives in Cloudflare's edge cache, and an older "stale" copy outlives it. When the fresh copy expires the stale one is served AT ONCE
//            and one background refresh runs (one per Worker instance), so nobody waits and 200 visitors can never trigger 200 rebuilds. If a rebuild fails
//            the stale copy keeps being served instead of an error page.
//  kvStream / kvJson   Optional Workers KV namespace (binding CONTENT) that the ingest job fills after every refresh (scripts/publish-artifacts.mjs).
//            When it is there, readers are served from it and never touch Supabase for story content. When it is not, everything still works through the edge cache.
//  memoGet / memoSet   A parsed copy kept inside this Worker instance for a couple of minutes, so megabytes of JSON are parsed once, not once per visitor.

export const STALE_SECONDS = 6 * 3600;
const REBUILDING = new Set();   // names being rebuilt in THIS instance: a plain flag, safe to share between requests
const MEMO = new Map();

export const memoGet = (name, now = Date.now()) => { const hot = MEMO.get(name); return hot && hot.until > now ? hot.value : null; };
export const memoSet = (name, value, seconds, now = Date.now()) => { MEMO.set(name, { until: now + seconds * 1000, value }); return value; };
export const memoClear = () => { MEMO.clear(); REBUILDING.clear(); };

const edgeCache = () => (typeof caches !== 'undefined' ? caches.default : null);
async function edgeGet(cache, key) { try { return cache ? await cache.match(key) : null; } catch { return null; } }
async function edgePut(cache, key, body, seconds) {
  try { await cache.put(key, new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${seconds}` } })); }
  catch (error) { console.warn('cache write skipped:', error?.message || error); }
}

// build() returns the text of the answer, or { body, cache: false } when the answer must not be kept (for example an empty story pool).
export async function swrText(req, ctx, name, ttl, build) {
  const cache = edgeCache();
  const fresh = new Request(new URL(`/__cache/${name}`, req.url).toString());
  const stale = new Request(new URL(`/__cache/${name}/stale`, req.url).toString());
  const hit = await edgeGet(cache, fresh);
  if (hit) return hit.text();
  const refresh = async () => {
    const built = await build();
    const body = typeof built === 'string' ? built : built.body;
    const keep = typeof built === 'string' ? !!built : built.cache !== false;
    if (cache && keep && body) { await edgePut(cache, fresh, body, ttl); await edgePut(cache, stale, body, STALE_SECONDS); }
    return body;
  };
  const old = await edgeGet(cache, stale);
  if (old) {
    if (!REBUILDING.has(name)) {
      REBUILDING.add(name);
      const job = refresh()
        .catch((error) => console.warn(`${name}: background refresh failed, still serving the previous copy:`, error?.message || error))
        .finally(() => REBUILDING.delete(name));
      if (ctx?.waitUntil) ctx.waitUntil(job); else await job;
    }
    return old.text();
  }
  return refresh();
}

// ---------- optional Workers KV (published by the ingest job) ----------
export async function kvStream(env, key) {
  if (!env?.CONTENT?.get) return null;
  try { return (await env.CONTENT.get(key, { type: 'stream', cacheTtl: 120 })) || null; } catch (error) { console.warn('kv: read skipped:', error?.message || error); return null; }
}
export async function kvJson(env, key) {
  if (!env?.CONTENT?.get) return null;
  try { return (await env.CONTENT.get(key, { type: 'json', cacheTtl: 120 })) || null; } catch (error) { console.warn('kv: read skipped:', error?.message || error); return null; }
}
