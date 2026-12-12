import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcilePaypal, drifted } from '../../scripts/reconcile-paypal.mjs';
import { publishArtifacts } from '../../scripts/publish-artifacts.mjs';
import { maintenance } from '../../scripts/nightly-maintenance.mjs';

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; });
function network(routes) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    let body; try { body = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : undefined; } catch { body = init.body; }
    calls.push({ url, init, body });
    for (const [needle, handler] of Object.entries(routes)) if (url.includes(needle)) return handler(url, init, body);
    return new Response('{"unexpected":"' + url + '"}', { status: 599 });
  };
  return calls;
}
const supa = { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service' };
const hours = (h) => new Date(Date.now() + h * 36e5).toISOString();

// ---------- PayPal reconciliation ----------
const paypalEnv = { ...supa, PAYPAL_CLIENT_ID: 'id', PAYPAL_CLIENT_SECRET: 'secret', PAYPAL_ENV: 'sandbox' };
const paid = { last_payment: { time: '2026-12-01T00:00:00Z' } };
test('Reconciliation fixes what a lost webhook left wrong, releases a trial cancelled in PayPal, and leaves everything in sync alone', async () => {
  const rows = [
    { user_id: 'aaaaaaaa-0000-0000-0000-000000000001', status: 'active', provider_subscription_id: 'I-A', current_period_end: hours(-72) },      // PayPal says it renewed: paid-until moved on
    { user_id: 'aaaaaaaa-0000-0000-0000-000000000002', status: 'active', provider_subscription_id: 'I-B', current_period_end: hours(100) },      // PayPal says SUSPENDED: payment problem
    { user_id: 'aaaaaaaa-0000-0000-0000-000000000003', status: 'trialing', provider_subscription_id: 'I-C', current_period_end: null },          // cancelled in PayPal before the first payment
    { user_id: 'aaaaaaaa-0000-0000-0000-000000000004', status: 'canceled', provider_subscription_id: 'I-D', current_period_end: hours(-24) },    // paid period over: nothing can change
    { user_id: 'aaaaaaaa-0000-0000-0000-000000000005', status: 'active', provider_subscription_id: 'I-E', current_period_end: hours(300) },      // already in sync
  ];
  const subs = {
    'I-A': { id: 'I-A', status: 'ACTIVE', custom_id: 'aaaaaaaa-0000-0000-0000-000000000001', billing_info: { ...paid, next_billing_time: hours(600) } },
    'I-B': { id: 'I-B', status: 'SUSPENDED', custom_id: 'aaaaaaaa-0000-0000-0000-000000000002', billing_info: paid },
    'I-C': { id: 'I-C', status: 'CANCELLED', custom_id: 'aaaaaaaa-0000-0000-0000-000000000003', billing_info: {} },
    'I-E': { id: 'I-E', status: 'ACTIVE', custom_id: 'aaaaaaaa-0000-0000-0000-000000000005', billing_info: { ...paid, next_billing_time: hours(300.5) } },
  };
  const calls = network({
    '/rest/v1/subscriptions?provider=eq.paypal': () => Response.json(rows),
    '/v1/oauth2/token': () => Response.json({ access_token: 't', expires_in: 3000 }),
    '/v1/billing/subscriptions/': (url) => Response.json(subs[url.split('/subscriptions/')[1]] || {}, { status: subs[url.split('/subscriptions/')[1]] ? 200 : 404 }),
    '/rpc/apply_payment_webhook': () => Response.json(true),
    '/rest/v1/subscriptions?user_id=eq.aaaaaaaa-0000-0000-0000-000000000003': () => new Response(null, { status: 204 }),
  });
  const result = await reconcilePaypal(paypalEnv, { today: '2026-12-08' });
  assert.deepEqual({ checked: result.checked, fixed: result.fixed, released: result.released, skipped: result.skipped, errors: result.errors }, { checked: 4, fixed: 2, released: 1, skipped: 1, errors: 0 });
  const applied = calls.filter((c) => c.url.includes('/rpc/apply_payment_webhook')).map((c) => c.body);
  assert.deepEqual(applied.map((b) => b.p_user_id).sort(), ['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']);
  assert.equal(applied.find((b) => b.p_user_id === 'aaaaaaaa-0000-0000-0000-000000000002').p_patch.status, 'past_due');
  assert.match(applied.find((b) => b.p_user_id === 'aaaaaaaa-0000-0000-0000-000000000001').p_event_key, /^paypal:reconcile:I-A:2026-12-08:/, 'one key per subscription per day: running twice changes nothing');
  const release = calls.find((c) => c.init.method === 'PATCH');
  assert.ok(release.url.includes('status=eq.trialing') && release.body.provider_subscription_id === null);
});

test('Reconciliation reports errors instead of guessing: a PayPal outage or a subscription that belongs to someone else', async () => {
  network({
    '/rest/v1/subscriptions?provider=eq.paypal': () => Response.json([{ user_id: 'aaaaaaaa-0000-0000-0000-000000000001', status: 'active', provider_subscription_id: 'I-X', current_period_end: hours(5) }, { user_id: 'aaaaaaaa-0000-0000-0000-000000000002', status: 'active', provider_subscription_id: 'I-Y', current_period_end: hours(5) }]),
    '/v1/oauth2/token': () => Response.json({ access_token: 't', expires_in: 3000 }),
    '/subscriptions/I-X': () => new Response('{}', { status: 500 }),
    '/subscriptions/I-Y': () => Response.json({ id: 'I-Y', status: 'ACTIVE', custom_id: 'bbbbbbbb-0000-0000-0000-000000000009', billing_info: paid }),
  });
  const result = await reconcilePaypal(paypalEnv);
  assert.equal(result.errors, 2);
  assert.equal(result.fixed, 0);
});

test('drift is a status change or a paid-until date that moved by more than a couple of hours', () => {
  assert.match(drifted({ status: 'active', current_period_end: hours(10) }, { status: 'past_due' }), /status active -> past_due/);
  assert.equal(drifted({ status: 'active', current_period_end: hours(10) }, { status: 'active', current_period_end: hours(10.5) }), '');
  assert.match(drifted({ status: 'active', current_period_end: hours(10) }, { current_period_end: hours(700) }), /paid-until/);
});

// ---------- publishing story data to Workers KV ----------
const vec = () => Array.from({ length: 384 }, (_, i) => (i % 7) / 10 + 0.0001234);
const cluster = { story_id: 'a', source_tier: 2, source_count: 3, embedding: vec(), published_at: new Date().toISOString(), expires_at: hours(24),
  stories: [{ id: 'a1', t: 'Article', u: 'https://x/1', s: 'Source' }] };
const publishRoutes = (clusters = [cluster]) => ({
  '/rest/v1/story_clusters': () => Response.json(clusters),
  '/rest/v1/story_notes': () => Response.json(clusters.length ? [{ story_id: 'a', headline: 'Article', summary: 'S', why_it_matters: 'W', do_next: 'D', entities: [], sources: [] }] : []),
  'api.cloudflare.com': () => Response.json({ success: true }),
});
test('Publishing writes the story pool and the brief pool to Workers KV (pro is the same pool), vectors rounded', async () => {
  const calls = network(publishRoutes());
  const out = await publishArtifacts({ ...supa, CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok', CLOUDFLARE_KV_NAMESPACE_ID: 'ns1' });
  assert.deepEqual(Object.keys(out.published), ['pool:lite', 'pool:pro', 'briefpool']);
  const puts = calls.filter((c) => c.init.method === 'PUT');
  assert.equal(puts.length, 3);
  assert.ok(puts.every((p) => p.url.includes('/accounts/acc/storage/kv/namespaces/ns1/values/') && p.url.includes('expiration_ttl=172800') && p.init.headers.authorization === 'Bearer tok'));
  assert.equal(JSON.parse(puts[0].init.body).plan, 'lite');
  assert.equal(JSON.parse(puts[1].init.body).plan, 'pro');
  const brief = JSON.parse(puts[2].init.body);
  assert.equal(brief.clusters.length, 1);
  assert.ok(brief.clusters[0].embedding.every((x) => Math.abs(x * 1000 - Math.round(x * 1000)) < 1e-9), 'vectors are rounded to 3 decimals');
  assert.equal(brief.notes[0][0], 'a');
});
test('Publishing is optional and never publishes an empty pool', async () => {
  assert.match((await publishArtifacts(supa)).skipped, /CLOUDFLARE_KV_NAMESPACE_ID/);
  network(publishRoutes([]));
  await assert.rejects(() => publishArtifacts({ ...supa, CLOUDFLARE_ACCOUNT_ID: 'a', CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_KV_NAMESPACE_ID: 'n' }), /empty/);
});

// ---------- nightly housekeeping ----------
test('Housekeeping prunes and rolls up once a day, and warns at 350 MB / fails at 430 MB', async () => {
  let size = 120 * 1024 * 1024;
  const calls = network({
    '/rpc/prune_old_data': () => Response.json({ events: 4 }),
    '/rpc/refresh_daily_rollup': () => new Response(null, { status: 204 }),
    '/rpc/db_health': () => Response.json({ db_bytes: size, top_tables: [{ table: 'story_notes', bytes: size / 2 }] }),
  });
  const lines = [];
  let out = await maintenance(supa, { daily: true, log: (l) => lines.push(l) });
  assert.deepEqual(out.pruned, { events: 4 });
  assert.equal(out.failed, false);
  assert.ok(calls.some((c) => c.url.includes('refresh_daily_rollup')));
  calls.length = 0;
  size = 360 * 1024 * 1024; out = await maintenance(supa, { log: (l) => lines.push(l) });
  assert.equal(calls.some((c) => c.url.includes('prune_old_data')), false, 'pruning only happens in the daily run');
  assert.ok(lines.some((l) => l.startsWith('::warning::')) && out.failed === false);
  size = 440 * 1024 * 1024; out = await maintenance(supa, { log: (l) => lines.push(l) });
  assert.equal(out.failed, true);
});
test('Housekeeping before the database upgrade is run only leaves a note', async () => {
  network({ '/rpc/': () => new Response('{}', { status: 404 }) });
  const out = await maintenance(supa, { daily: true, log: () => {} });
  assert.equal(out.failed, false);
  assert.ok(out.notes.length >= 2 && out.notes[0].includes('017_launch_hardening'));
});
