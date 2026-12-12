import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { swrText, kvStream, kvJson, memoGet, memoSet, memoClear } from '../src/edge-cache.js';
import { allowAction, resetLocalLimits } from '../src/local-limit.js';

// A tiny stand-in for Cloudflare's edge cache that honours max-age, with a clock the tests control.
let clock = 1_000_000;
const realNow = Date.now;
function installCache() {
  const store = new Map();
  globalThis.caches = { default: {
    match: async (req) => { const hit = store.get(req.url); return hit && hit.until > clock ? new Response(hit.text) : undefined; },
    put: async (req, res) => { const age = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 0); store.set(req.url, { text: await res.text(), until: clock + age * 1000 }); },
  } };
  return store;
}
const req = new Request('https://binglesignal.com/api/x');
beforeEach(() => { clock = 1_000_000; Date.now = () => clock; memoClear(); resetLocalLimits(); installCache(); });
test.after(() => { Date.now = realNow; delete globalThis.caches; });
const tick = (seconds) => { clock += seconds * 1000; };
const waiting = () => { const jobs = []; return { jobs, waitUntil: (p) => jobs.push(p) }; };

test('a built answer is kept fresh and served without building again', async () => {
  let builds = 0;
  const build = async () => { builds++; return `v${builds}`; };
  assert.equal(await swrText(req, undefined, 'a', 60, build), 'v1');
  assert.equal(await swrText(req, undefined, 'a', 60, build), 'v1');
  assert.equal(builds, 1);
});

test('when the fresh copy expires, 50 visitors get the old copy at once and exactly ONE refresh runs', async () => {
  let builds = 0;
  const build = async () => { builds++; await new Promise((r) => setTimeout(r, 5)); return `v${builds}`; };
  await swrText(req, undefined, 'b', 60, build);
  tick(61);
  const ctx = waiting();
  const answers = await Promise.all(Array.from({ length: 50 }, () => swrText(req, ctx, 'b', 60, build)));
  assert.deepEqual([...new Set(answers)], ['v1'], 'nobody waits for the rebuild');
  await Promise.all(ctx.jobs);
  assert.equal(builds, 2, 'one rebuild, not fifty');
  assert.equal(await swrText(req, ctx, 'b', 60, build), 'v2', 'the next reader gets the refreshed copy');
});

test('a failed rebuild keeps serving the previous copy; with nothing cached the error is raised', async () => {
  await swrText(req, undefined, 'c', 60, async () => 'good');
  tick(61);
  const ctx = waiting();
  assert.equal(await swrText(req, ctx, 'c', 60, async () => { throw new Error('supabase down'); }), 'good');
  await Promise.all(ctx.jobs);
  assert.equal(await swrText(req, waiting(), 'c', 60, async () => { throw new Error('still down'); }), 'good');
  await assert.rejects(() => swrText(req, undefined, 'never-built', 60, async () => { throw new Error('boom'); }), /boom/);
});

test('an answer marked cache:false (an empty story pool) is never kept', async () => {
  let builds = 0;
  const build = async () => { builds++; return { body: '{"items":[]}', cache: false }; };
  assert.equal(await swrText(req, undefined, 'd', 60, build), '{"items":[]}');
  await swrText(req, undefined, 'd', 60, build);
  assert.equal(builds, 2);
});

test('the stale copy outlives the fresh one by hours, then is gone', async () => {
  await swrText(req, undefined, 'e', 60, async () => 'x');
  tick(5 * 3600);
  const ctx = waiting();
  assert.equal(await swrText(req, ctx, 'e', 60, async () => 'y'), 'x');
  await Promise.all(ctx.jobs);
  tick(4 * 3600);                       // 9 hours in: the copy refreshed at hour 5 is still within its 6 hours
  assert.equal(await swrText(req, waiting(), 'e', 60, async () => 'z'), 'y');
  tick(4 * 3600);                       // 13 hours in: nothing is left, so the reader waits for a real build
  assert.equal(await swrText(req, undefined, 'e', 60, async () => 'w'), 'w');
});

test('Workers KV is optional: no binding means null, a binding is read as a stream or as JSON, and a KV error never breaks the page', async () => {
  assert.equal(await kvStream({}, 'k'), null);
  assert.equal(await kvJson({}, 'k'), null);
  const seen = [];
  const CONTENT = { get: async (key, opts) => { seen.push([key, opts.type]); return opts.type === 'json' ? { clusters: [1] } : new Response('body').body; } };
  assert.ok(await kvStream({ CONTENT }, 'pool:lite'));
  assert.deepEqual(await kvJson({ CONTENT }, 'briefpool'), { clusters: [1] });
  assert.deepEqual(seen, [['pool:lite', 'stream'], ['briefpool', 'json']]);
  assert.equal(await kvJson({ CONTENT: { get: async () => { throw new Error('kv down'); } } }, 'k'), null);
});

test('the in-instance memo expires', () => {
  memoSet('m', { a: 1 }, 120);
  assert.deepEqual(memoGet('m'), { a: 1 });
  tick(121);
  assert.equal(memoGet('m'), null);
});

test('per-person write limits: the Nth+1 call in a minute is refused, another person and the next minute are not affected', () => {
  for (let i = 0; i < 20; i++) assert.equal(allowAction('u1:/api/watchlist', 20, 60000, clock), true);
  assert.equal(allowAction('u1:/api/watchlist', 20, 60000, clock), false);
  assert.equal(allowAction('u2:/api/watchlist', 20, 60000, clock), true);
  assert.equal(allowAction('u1:/api/watchlist', 20, 60000, clock + 61000), true);
});

// ---------- /api/usage ----------
const USER = { id: 'aaaaaaaa-0000-0000-0000-000000000009' };
const env = { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' };
function fakeNetwork(bump = () => Response.json(null)) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    url = String(url); calls.push({ url, init });
    if (url.includes('/auth/v1/user')) return Response.json(USER);
    if (url.includes('/rest/v1/subscriptions')) return Response.json([{ plan: 'lite', status: 'active' }]);
    if (url.includes('/rpc/bump_usage')) return bump();
    return Response.json([]);
  };
  return calls;
}
const usage = (body) => new Request('https://binglesignal.com/api/usage', { method: 'POST', headers: { authorization: 'Bearer jwt' }, body: JSON.stringify(body) });

test('/api/usage counts one allowed feature + action for the signed-in person, and refuses anything unknown', async () => {
  const calls = fakeNetwork();
  const ok = await worker.fetch(usage({ feature: 'brief', action: 'item_done' }), env);
  assert.deepEqual(await ok.json(), { ok: true, recorded: true });
  const rpc = calls.find((c) => c.url.includes('/rpc/bump_usage'));
  assert.deepEqual(JSON.parse(rpc.init.body), { p_user_id: USER.id, p_feature: 'brief', p_action: 'item_done', p_n: 1 });
  assert.equal((await worker.fetch(usage({ feature: 'hack', action: 'item_done' }), env)).status, 400);
  assert.equal((await worker.fetch(usage({ feature: 'brief', action: '<script>' }), env)).status, 400);
});

test('/api/usage never breaks the page: before the database upgrade is run the ping is dropped quietly', async () => {
  fakeNetwork(() => new Response('{"message":"function not found"}', { status: 404 }));
  const res = await worker.fetch(usage({ feature: 'read', action: 'open' }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, recorded: false });
});

test('a script cannot write more than 120 usage pings a minute through one account', async () => {
  fakeNetwork();
  let last;
  for (let i = 0; i < 121; i++) last = await worker.fetch(usage({ feature: 'brief', action: 'open' }), env);
  assert.equal(last.status, 429);
});

test('/api/usage takes a whole visit in one request: up to 10 counters, each with a count, all validated', async () => {
  const calls = fakeNetwork();
  const ok = await worker.fetch(usage({ events: [{ feature: 'brief', action: 'item_done', n: 4 }, { feature: 'brief', action: 'open' }, { feature: 'read', action: 'like', n: 9999 }] }), env);
  assert.deepEqual(await ok.json(), { ok: true, recorded: true });
  const sent = calls.filter((c) => c.url.includes('/rpc/bump_usage')).map((c) => JSON.parse(c.init.body));
  assert.deepEqual(sent.map((s) => [s.p_feature, s.p_action, s.p_n]), [['brief', 'item_done', 4], ['brief', 'open', 1], ['read', 'like', 500]], 'counts are clamped to 1..500');
  assert.equal((await worker.fetch(usage({ events: [{ feature: 'brief', action: 'open' }, { feature: 'nope', action: 'open' }] }), env)).status, 400, 'one bad event refuses the batch');
  assert.equal((await worker.fetch(usage({ events: [] }), env)).status, 400);
});
