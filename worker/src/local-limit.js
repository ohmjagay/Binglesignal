// Best-effort per-person limits for the endpoints that write to the database (feedback, profile, watchlist, usage pings).
// It lives inside one Worker instance, so it is not exact across the world, but it stops a script from writing thousands of rows through a single free-trial
// account, costs no extra request and needs no Durable Object. Payments keep their own stricter, shared limiter (rate-limit.js).
const hits = new Map();
export function allowAction(key, max, windowMs = 60000, now = Date.now()) {
  const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) { hits.set(key, recent); return false; }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  return true;
}
export const resetLocalLimits = () => hits.clear();
