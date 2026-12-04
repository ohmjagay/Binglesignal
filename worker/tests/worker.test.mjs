import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import worker, { verifyRazorpay, verifyStandardWebhook, mapRazorpay, mapGlobal, teaserItems, razorpayRails } from '../src/index.js';
import { betaTestReport, handleEmailRequest, isValidBetaSchedule } from '../src/email-beta.js';

const env = {
  SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
  INR_UNIT_RUPEES: '5',   // the tests in this file were written for the older five-rupee mode; the exact-rupee mode has its own tests
  RAZORPAY_ENABLED: 'true', RAZORPAY_KEY_ID: 'rzp_test_1', RAZORPAY_KEY_SECRET: 'secret', RAZORPAY_WEBHOOK_SECRET: 'hooksecret',
  RAZORPAY_PLAN_PRO_MONTHLY: 'plan_pro_m', RAZORPAY_PLAN_LITE_MONTHLY: 'plan_lite_m',
  RAZORPAY_PLAN_PRO_YEARLY: 'plan_pro_y', RAZORPAY_PLAN_LITE_YEARLY: 'plan_lite_y',
  RAZORPAY_PLAN_PRO_MONTHLY_USD: 'plan_pro_usd_m', RAZORPAY_PLAN_LITE_MONTHLY_USD: 'plan_lite_usd_m',
  RAZORPAY_PLAN_PRO_YEARLY_USD: 'plan_pro_usd_y', RAZORPAY_PLAN_LITE_YEARLY_USD: 'plan_lite_usd_y',
  GLOBAL_WEBHOOK_SECRET: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', GLOBAL_LINK_PRO_MONTH: 'https://pay.example.com/pro',
  GLOBAL_PRODUCT_LITE_MONTH: 'product_lite_m', GLOBAL_PRODUCT_PRO_MONTH: 'product_pro_m',
  GLOBAL_PRODUCT_LITE_YEAR: 'product_lite_y', GLOBAL_PRODUCT_PRO_YEAR: 'product_pro_y',
  API_RATE_LIMITS: {
    idFromName: (name) => name,
    get: () => ({ fetch: async () => Response.json({ allowed: true }) }),
  },
};
const USER = { id: 'aaaaaaaa-0000-0000-0000-000000000001', email: 'Ria@Example.com' };
const parse = (s) => { try { return JSON.parse(s); } catch { return s; } };
function fakeNetwork(routes = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    calls.push({ url, init, body: init.body ? parse(init.body) : undefined });
    for (const [needle, reply] of Object.entries(routes)) if (url.includes(needle)) return reply();
    return new Response('[]', { status: 200 });
  };
  return calls;
}
// What an INR checkout talks to besides Supabase: the exchange-rate source and Razorpay's plan lookup (must be a 5-rupee plan).
const inrRoutes = ({ rate = 88.4, planAmount = 500 } = {}) => ({
  'api.frankfurter.dev': () => Response.json({ rates: { INR: rate } }),
  'api.razorpay.com/v1/plans/': () => Response.json({ item: { currency: 'INR', amount: planAmount } }),
});
const subscriptionCall = (calls) => calls.find((c) => c.url.endsWith('/v1/subscriptions'));
const post = (path, body, headers = {}) =>
  new Request('https://binglesignal.com' + path, {
    method: 'POST',
    headers: { 'cf-connecting-ip': '203.0.113.1', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const rzpSig = (raw) => createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex');
const rzpEvent = (event, extra = {}) => ({ event, created_at: 1793000000, payload: { subscription: { entity: {
  id: 'sub_123', plan_id: 'plan_pro_m', customer_id: 'cust_1', current_end: 1795600000,
  notes: { user_id: USER.id, plan: 'lite' }, ...extra } } } });

test('Public pricing is centralized: one $5 price for everyone, editable plan text in config.js', async () => {
  const config = await readFile(new URL('../../public/config.js', import.meta.url), 'utf8');
  const context = { window: {} };
  runInNewContext(config, context);
  const BS = JSON.parse(JSON.stringify(context.window.BS));
  assert.deepEqual(BS.price, { usd: 5 });
  assert.equal(BS.prices, undefined);
  assert.equal(BS.plan.name, 'BingleSignal Briefing');
  assert.ok(Array.isArray(BS.plan.features) && BS.plan.features.length >= 1);
  const { USD_PRICE } = await import('../src/pricing.js');
  assert.equal(USD_PRICE, BS.price.usd, 'config.js price.usd and worker/src/pricing.js USD_PRICE must match');
  const premium = await readFile(new URL('../../public/premium.js', import.meta.url), 'utf8');
  assert.match(premium, /BS\.plan/);
  assert.doesNotMatch(premium, /GSTIN|gstin/);
  assert.doesNotMatch(premium, /\$2\.99|\$5\.99|month: '99'/);
  const vars = await readFile(new URL('../../.dev.vars.example', import.meta.url), 'utf8');
  for (const variable of [
    'RAZORPAY_PLAN_LITE_MONTHLY',
    'RAZORPAY_PLAN_LITE_MONTHLY_USD',
    'DEEPSEEK_API_KEY',
    'DEEPSEEK_MODEL',
  ]) assert.match(vars, new RegExp(`^${variable}=`, 'm'));
  assert.doesNotMatch(vars, /^EMAIL_AI_(PROVIDER|ENDPOINT|API_KEY|MODEL)=/m);
  const index = await readFile(new URL('../../public/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(index, /pagead2\.googlesyndication\.com|adsbygoogle/i);
});

test('Trust page, security contact, and Google Limited Use wording are published', async () => {
  const trust = await readFile(new URL('../../public/trust.html', import.meta.url), 'utf8');
  const security = await readFile(new URL('../../public/.well-known/security.txt', import.meta.url), 'utf8');
  const privacy = await readFile(new URL('../../public/privacy.html', import.meta.url), 'utf8');
  const contact = await readFile(new URL('../../public/contact.html', import.meta.url), 'utf8');
  assert.match(trust, /Email data lifecycle/);
  assert.match(trust, /configured AI provider/);
  assert.match(trust, /Raw message text is not stored/);
  assert.match(security, /Contact: mailto:security@binglesignal\.com/);
  assert.match(privacy, /Google API Services User Data Policy, including the Limited Use requirements/);
  assert.match(contact, /Name: OHM JAGAY/);
  assert.doesNotMatch(contact, /to be published here/);
});

test('Standard Webhooks: the official test vector verifies, tampering and old messages fail', async () => {
  const h = new Headers({ 'webhook-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek', 'webhook-timestamp': '1614265330',
    'webhook-signature': 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=' });
  const now = 1614265330 * 1000;
  assert.equal(await verifyStandardWebhook('{"test": 2432232314}', h, env.GLOBAL_WEBHOOK_SECRET, now), true);
  assert.equal(await verifyStandardWebhook('{"test": 2432232315}', h, env.GLOBAL_WEBHOOK_SECRET, now), false);
  assert.equal(await verifyStandardWebhook('{"test": 2432232314}', h, env.GLOBAL_WEBHOOK_SECRET, now + 3600e3), false);
});

test('Razorpay signature: good passes, bad fails', async () => {
  assert.equal(await verifyRazorpay('{"a":1}', rzpSig('{"a":1}'), env.RAZORPAY_WEBHOOK_SECRET), true);
  assert.equal(await verifyRazorpay('{"a":2}', rzpSig('{"a":1}'), env.RAZORPAY_WEBHOOK_SECRET), false);
});

test('Razorpay webhook: a successful charge applies the configured plan in one idempotent database call', async () => {
  const calls = fakeNetwork();
  const raw = JSON.stringify(rzpEvent('subscription.charged'));
  const res = await worker.fetch(post('/api/webhooks/razorpay', raw, { 'x-razorpay-signature': rzpSig(raw), 'x-razorpay-event-id': 'evt_1' }), env);
  assert.equal(res.status, 200);
  const rpc = calls.find((c) => c.url.includes('/rpc/apply_payment_webhook'));
  assert.ok(rpc, 'event processing and de-duplication use one transaction');
  assert.equal(rpc.body.p_event_key, 'razorpay:evt_1');
  assert.equal(rpc.body.p_user_id, USER.id);
  assert.equal(rpc.body.p_patch.status, 'active');
  assert.equal(rpc.body.p_patch.plan, 'pro');
  assert.equal(rpc.body.p_patch.billing_interval, 'month');
  assert.equal(rpc.body.p_patch.currency, 'INR');
  assert.equal(rpc.body.p_patch.current_period_end, new Date(1795600000 * 1000).toISOString());
  assert.equal(calls.some((c) => c.init.method === 'PATCH' && c.url.includes('/subscriptions?')), false);
});

test('Razorpay webhook: wrong signature is rejected and nothing is written', async () => {
  const calls = fakeNetwork();
  const raw = JSON.stringify(rzpEvent('subscription.charged'));
  const res = await worker.fetch(post('/api/webhooks/razorpay', raw, { 'x-razorpay-signature': 'nope' }), env);
  assert.equal(res.status, 401);
  assert.equal(calls.length, 0);
});

test('Razorpay mapping: pending -> past_due, halted -> expired, cancelled -> canceled, unknown -> ignored', () => {
  assert.equal(mapRazorpay(rzpEvent('subscription.pending'), env).patch.status, 'past_due');
  assert.equal(mapRazorpay(rzpEvent('subscription.halted'), env).patch.status, 'expired');
  assert.equal(mapRazorpay(rzpEvent('subscription.cancelled'), env).patch.status, 'canceled');
  assert.equal(mapRazorpay(rzpEvent('subscription.authenticated'), env).patch.status, undefined);
  assert.equal(mapRazorpay(rzpEvent('payment.captured'), env), null);
  assert.equal(mapRazorpay(rzpEvent('subscription.charged', { plan_id: 'unconfigured' }), env).error, 'unknown_plan');
  assert.equal(mapRazorpay(rzpEvent('subscription.updated', { plan_id: 'plan_pro_usd_y' }), env).patch.currency, 'USD');
  assert.equal(mapRazorpay(rzpEvent('payment.failed'), env).patch.status, 'past_due');
});

test('Payment hardening migration makes checkout reservations private and webhook apply atomic', async () => {
  const migration = await readFile(new URL('../../supabase/009_payment_hardening.sql', import.meta.url), 'utf8');
  assert.match(migration, /create table if not exists public\.payment_checkout_sessions/);
  assert.match(migration, /alter table public\.payment_checkout_sessions enable row level security/);
  assert.match(migration, /revoke all on table public\.payment_checkout_sessions from public, anon, authenticated/);
  assert.match(migration, /on conflict \(id\) do nothing/);
  assert.match(migration, /get diagnostics inserted_count = row_count/);
  assert.match(migration, /if inserted_count = 0 then return false/);
  assert.match(migration, /update public\.subscriptions s set/);
});

test('checkout currency migration supports the current INR and USD plans without changing older migrations', async () => {
  const migration = await readFile(new URL('../../supabase/011_checkout_currency_support.sql', import.meta.url), 'utf8');
  assert.match(migration, /alter table public\.payment_checkout_sessions/);
  assert.match(migration, /drop constraint if exists payment_checkout_sessions_currency_check/);
  assert.match(migration, /add constraint payment_checkout_sessions_currency_check\s+check \(currency in \('INR', 'USD'\)\)/);
});

test('Checkout without login -> 401', async () => {
  fakeNetwork();
  assert.equal((await worker.fetch(post('/api/checkout', { plan: 'pro' }), env)).status, 401);
});

test('Checkout rate limiting fails closed and returns 429 when the address is over quota', async () => {
  fakeNetwork();
  const limited = {
    ...env,
    API_RATE_LIMITS: {
      idFromName: (name) => name,
      get: () => ({ fetch: async () => Response.json({ allowed: false }) }),
    },
  };
  const response = await worker.fetch(post('/api/checkout', { plan: 'pro' }), limited);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '600');
});

test('Payment-changing routes fail closed when rate-limit storage is unavailable', async () => {
  fakeNetwork();
  const noLimiter = { ...env, API_RATE_LIMITS: undefined };
  const response = await worker.fetch(post('/api/cancel', {}, { 'cf-connecting-ip': '203.0.113.8' }), noLimiter);
  assert.equal(response.status, 503);
});

test('Browser authentication requires a Turnstile token and the site sends no inline script', async () => {
  const app = await readFile(new URL('../../public/app.js', import.meta.url), 'utf8');
  const config = await readFile(new URL('../../public/config.js', import.meta.url), 'utf8');
  const premium = await readFile(new URL('../../public/premium.js', import.meta.url), 'utf8');
  const auth = await readFile(new URL('../src/supabase.js', import.meta.url), 'utf8');
  const index = await readFile(new URL('../../public/index.html', import.meta.url), 'utf8');
  const headers = await readFile(new URL('../../public/_headers', import.meta.url), 'utf8');
  assert.match(app, /captcha_token:captchaToken/);
  assert.match(app, /challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/);
  assert.match(app, /auth\/v1\/factors/);
  assert.match(premium, /Set up authenticator/);
  assert.match(auth, /payload\.aal === 'aal2'/);
  assert.match(config, /turnstileSiteKey/);
  assert.doesNotMatch(index, /<script type="module">\s*[\r\n]/);
  assert.match(headers, /Strict-Transport-Security:/);
  assert.match(headers, /X-Frame-Options: DENY/);
  assert.match(headers, /Content-Security-Policy-Report-Only:.*frame-ancestors 'none'/);
});

test('Checkout (India): subscribing during the free trial keeps the unused trial days: the first charge waits until the trial ends (start_at)', async () => {
  const trialEnd = Date.now() + 3 * 86400e3;
  const calls = fakeNetwork({
    '/auth/v1/user': () => Response.json(USER),
    '/rpc/reserve_payment_checkout': () => Response.json({ state: 'reserved' }),
    '/rpc/finish_payment_checkout': () => Response.json(true),
    'select=status,trial_ends_at': () => Response.json([{ status: 'trialing', trial_ends_at: new Date(trialEnd).toISOString() }]),
    ...inrRoutes(),
    'api.razorpay.com': () => Response.json({ id: 'sub_new', short_url: 'https://rzp.io/i/abc' }),
  });
  const res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'INR' }, { authorization: 'Bearer jwt', 'cf-ipcountry': 'IN' }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { provider: 'razorpay', key_id: 'rzp_test_1', subscription_id: 'sub_new', short_url: 'https://rzp.io/i/abc' });
  const rz = subscriptionCall(calls);
  assert.equal(rz.body.plan_id, 'plan_lite_m');
  assert.equal(rz.body.quantity, 105, '$5 x 88.4 = 442 rupees + 18% GST (80) = 522, rounded up to 525 = 105 units of the 5-rupee plan');
  assert.equal(rz.body.notes.total_inr, '525');
  assert.equal(rz.body.notes.user_id, USER.id);
  assert.equal(rz.body.start_at, Math.floor(trialEnd / 1000), 'trial ends 25 Nov, subscribed 22 Nov: first payment 25 Nov, the 3 unused days are added to the plan');
  assert.ok(rz.body.expire_by > Math.floor(Date.now() / 1000));
  assert.ok(calls.some((call) => call.url.includes('/rpc/reserve_payment_checkout')));
  assert.equal(rz.init.headers.authorization, 'Basic ' + btoa('rzp_test_1:secret'));
});

test('Checkout (outside India): the same single plan is sold in USD through Razorpay', async () => {
  const calls = fakeNetwork({
    '/auth/v1/user': () => Response.json(USER),
    '/rpc/reserve_payment_checkout': () => Response.json({ state: 'reserved' }),
    '/rpc/finish_payment_checkout': () => Response.json(true),
    'select=status,trial_ends_at': () => Response.json([]),
    'api.razorpay.com': () => Response.json({ id: 'sub_x', short_url: 'https://rzp.io/i/x' }),
  });
  const res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD' }, { authorization: 'Bearer jwt', 'cf-ipcountry': 'DE' }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { provider: 'razorpay', key_id: 'rzp_test_1', subscription_id: 'sub_x', short_url: 'https://rzp.io/i/x' });
  const rz = subscriptionCall(calls);
  assert.equal(rz.body.plan_id, 'plan_lite_usd_m');
  assert.equal(rz.body.quantity, 1, 'dollars are charged straight from the $5 USD plan');
  assert.equal(calls.some((c) => c.url.includes('frankfurter') || c.url.includes('/v1/plans/')), false, 'no exchange-rate lookup for dollar checkouts');
  assert.equal(rz.body.notes.currency, 'USD');
  assert.equal(calls.some((c) => c.url.includes('pay.example.com')), false);
});

test('Checkout always sells the one monthly plan, whatever plan or period the browser asks for', async () => {
  const calls = fakeNetwork({
    '/auth/v1/user': () => Response.json(USER),
    '/rpc/reserve_payment_checkout': () => Response.json({ state: 'reserved' }),
    '/rpc/finish_payment_checkout': () => Response.json(true),
    'select=status,trial_ends_at': () => Response.json([]),
    ...inrRoutes(),
    'api.razorpay.com': () => Response.json({ id: 'sub_x', short_url: 'https://rzp.io/i/x' }),
  });
  const headers = { authorization: 'Bearer jwt', 'cf-ipcountry': 'IN' };
  const res = await worker.fetch(post('/api/checkout', { plan: 'pro', currency: 'INR' }, headers), env);
  assert.equal(res.status, 200);
  const rz = subscriptionCall(calls);
  assert.equal(rz.body.plan_id, 'plan_lite_m');
  assert.equal(rz.body.notes.plan, 'lite');
  assert.equal(rz.body.notes.interval, 'month');
  assert.equal(rz.body.total_count, 120);
  const before = calls.length;
  const yearly = await worker.fetch(post('/api/checkout', { interval: 'year', currency: 'INR' }, headers), env);
  assert.equal(yearly.status, 400);
  assert.equal(calls.slice(before).some((c) => c.url.includes('/rpc/') || c.url.includes('api.razorpay.com')), false);
});

test('Checkout says so, and reserves nothing, when the Razorpay plan for the currency is not configured', async () => {
  const calls = fakeNetwork({ '/auth/v1/user': () => Response.json(USER) });
  const res = await worker.fetch(post('/api/checkout', { currency: 'USD' }, { authorization: 'Bearer jwt', 'cf-ipcountry': 'DE' }),
    { ...env, RAZORPAY_PLAN_LITE_MONTHLY_USD: '' });
  assert.equal(res.status, 503);
  assert.equal(calls.some((c) => c.url.includes('/rpc/reserve_payment_checkout')), false);
});

test('Checkout returns the reserved URL instead of creating a second provider checkout', async () => {
  const calls = fakeNetwork({
    '/auth/v1/user': () => Response.json(USER),
    '/rpc/reserve_payment_checkout': () => Response.json({
      state: 'open', provider: 'global', checkout_url: 'https://pay.example.com/existing',
    }),
  });
  const res = await worker.fetch(post('/api/checkout', { plan: 'pro', interval: 'month', currency: 'USD' },
    { authorization: 'Bearer test-token', 'cf-ipcountry': 'DE' }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { provider: 'global', url: 'https://pay.example.com/existing', existing: true });
  assert.equal(calls.some((call) => call.url.includes('api.razorpay.com')), false);
});

test('Checkout rejects malformed GSTIN before reserving or contacting a payment provider', async () => {
  const calls = fakeNetwork({ '/auth/v1/user': () => Response.json(USER) });
  const res = await worker.fetch(post('/api/checkout', {
    plan: 'pro', interval: 'month', currency: 'INR', gstin: 'not-a-gstin',
  }, { authorization: 'Bearer test-token', 'cf-ipcountry': 'IN' }), env);
  assert.equal(res.status, 400);
  assert.equal(calls.some((call) => call.url.includes('/rpc/reserve_payment_checkout')), false);
});

test('Plan switch uses the verified Razorpay update parameters and upgrades immediately', async () => {
  const calls = fakeNetwork({
    '/auth/v1/user': () => Response.json(USER),
    'select=provider,provider_subscription_id,status,plan,currency,billing_interval': () =>
      Response.json([{ provider: 'razorpay', provider_subscription_id: 'sub_9', status: 'active',
        plan: 'lite', currency: 'INR', billing_interval: 'month' }]),
    'api.razorpay.com': () => Response.json({ id: 'sub_9', status: 'active' }),
  });
  const res = await worker.fetch(post('/api/plan/switch', { plan: 'pro', apply_at: 'now' },
    { authorization: 'Bearer test-token' }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, plan: 'pro', scheduled_for: 'now' });
  const update = calls.find((call) => call.url.includes('api.razorpay.com'));
  assert.equal(update.init.method, 'PATCH');
  assert.equal(update.body.plan_id, 'plan_pro_m');
  assert.equal(update.body.schedule_change_at, 'now');
});

test('Global webhook: signed subscription.active activates the user named in metadata', async () => {
  const calls = fakeNetwork();
  const raw = JSON.stringify({ type: 'subscription.active', timestamp: '2026-11-02T10:00:00Z',
    data: { subscription_id: 'sub_g1', product_id: 'product_lite_m', next_billing_date: '2026-12-02T10:00:00Z',
      metadata: { user_id: USER.id, plan: 'pro' }, customer: { email: USER.email } } });
  const id = 'msg_1', ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac('sha256', Buffer.from(env.GLOBAL_WEBHOOK_SECRET.slice(6), 'base64')).update(`${id}.${ts}.${raw}`).digest('base64');
  const res = await worker.fetch(post('/api/webhooks/global', raw, { 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': 'v1,' + sig }), env);
  assert.equal(res.status, 200);
  const transaction = calls.find((c) => c.url.includes('/rpc/apply_payment_webhook'));
  assert.equal(transaction.body.p_patch.status, 'active');
  assert.equal(transaction.body.p_patch.plan, 'lite');
  assert.equal(transaction.body.p_patch.billing_interval, 'month');
  assert.equal(transaction.body.p_patch.currency, 'USD');
});

test('Global mapping: on_hold -> past_due; email-only webhooks are ignored', () => {
  const ev = (type) => ({ type, data: { customer: { email: 'x@y.com' } } });
  assert.equal(mapGlobal({ type: 'subscription.on_hold', data: {
    metadata: { user_id: USER.id }, product_id: 'product_pro_y',
  } }, env).patch.status, 'past_due');
  assert.equal(mapGlobal(ev('subscription.on_hold')), null);
  assert.equal(mapGlobal(ev('payment.succeeded')), null);
});

test('Health says the legacy rupee rail is on only when RAZORPAY_ENABLED is set, and never reports the visitor country', async () => {
  const get = async (e) => (await worker.fetch(new Request('https://binglesignal.com/api/health', { headers: { 'cf-ipcountry': 'IN' } }), e)).json();
  const on = await get(env);
  assert.equal(on.razorpay_enabled, true);
  assert.equal('country' in on, false, 'the site is US-only: nothing depends on the visitor country');
  const { RAZORPAY_ENABLED: _off, ...without } = env;
  const off = await get(without);
  assert.equal(off.razorpay_enabled, false);
  assert.deepEqual([off.rails.razorpay, off.rails.razorpay_inr, off.rails.razorpay_usd], [false, false, false], 'with the switch off, Razorpay is never offered, whatever keys are present');
});

test('Health says which Razorpay plans are configured and never exposes a secret', async () => {
  const full = await (await worker.fetch(new Request('https://binglesignal.com/api/health'), env)).json();
  assert.deepEqual(full.rails, { razorpay: true, razorpay_inr: true, razorpay_usd: true, paypal: false });   // paypal: false = PayPal not configured in this test env
  assert.equal(JSON.stringify(full).includes('secret'), false);
  assert.deepEqual(razorpayRails({ ...env, RAZORPAY_PLAN_LITE_MONTHLY_USD: '' }), { razorpay: true, razorpay_inr: true, razorpay_usd: false });
  assert.deepEqual(razorpayRails({ ...env, RAZORPAY_KEY_SECRET: '' }), { razorpay: false, razorpay_inr: false, razorpay_usd: false });
  const empty = await (await worker.fetch(new Request('https://binglesignal.com/api/health'), {})).json();
  assert.deepEqual(empty.rails, { razorpay: false, razorpay_inr: false, razorpay_usd: false, paypal: false });
});

const teaserCluster = (id, q, extra = {}) => ({ story_id: id, source_count: 3, stories: [{
  id: `${id}-a`, t: `Headline ${id}`, u: `https://news.example/${id}`, s: 'Example News', d: 1793000000, k: ['business'], q, g: ['US'], ...extra,
}] });

test('Teaser items are headline-only, best first, and skip videos and unsafe links', () => {
  const items = teaserItems([
    teaserCluster('low', 0.2), teaserCluster('high', 0.9), teaserCluster('mid', 0.5),
    teaserCluster('video', 0.99, { v: 1, vid: 'abc' }),
    teaserCluster('badlink', 0.8, { u: 'javascript:alert(1)' }),
  ], 2);
  assert.deepEqual(items.map((item) => item.c), ['high', 'mid']);
  assert.deepEqual(Object.keys(items[0]).sort(), ['c', 'd', 'id', 'k', 'lg', 'n', 'q', 'r', 's', 't', 'u']);   // lg = website of the source, for its small logo
  assert.equal(items[0].lg, 'news.example');
  assert.equal(items[0].r, 'US');
  assert.equal(items[0].d, new Date(1793000000 * 1000).toISOString());
});

test('GET /api/teaser serves a cacheable teaser from Supabase and fails soft when there is nothing to show', async () => {
  fakeNetwork({ story_clusters: () => Response.json([teaserCluster('a', 0.7), teaserCluster('b', 0.4)]) });
  const res = await worker.fetch(new Request('https://binglesignal.com/api/teaser'), env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /public, max-age=300/);
  const body = await res.json();
  assert.equal(body.n, 2);
  assert.equal(body.items[0].c, 'a');
  fakeNetwork({ story_clusters: () => Response.json([]) });
  assert.equal((await worker.fetch(new Request('https://binglesignal.com/api/teaser'), env)).status, 503);
  fakeNetwork({ story_clusters: () => new Response('boom', { status: 500 }) });
  assert.equal((await worker.fetch(new Request('https://binglesignal.com/api/teaser'), env)).status, 503);
});

// ===== Razorpay go-live fixes F1 to F4 =====
test('Checkout: the Razorpay link and the database reservation expire at the very same moment, 20 minutes ahead (Razorpay needs at least 15)', async () => {
  const calls = fakeNetwork({
    '/auth/v1/user': () => Response.json(USER),
    '/rpc/reserve_payment_checkout': () => Response.json({ state: 'reserved' }),
    '/rpc/finish_payment_checkout': () => Response.json(true),
    'select=status,trial_ends_at': () => Response.json([]),
    'api.razorpay.com': () => Response.json({ id: 'sub_x', short_url: 'https://rzp.io/i/x' }),
  });
  const before = Math.floor(Date.now() / 1000);
  const res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD' }, { authorization: 'Bearer jwt', 'cf-ipcountry': 'DE' }), env);
  assert.equal(res.status, 200);
  const reservedUntil = calls.find((c) => c.url.includes('/rpc/reserve_payment_checkout')).body.p_expires_at;
  const { expire_by } = subscriptionCall(calls).body;
  assert.equal(expire_by, Math.floor(Date.parse(reservedUntil) / 1000), 'same moment, so a second checkout cannot start while the first link is still valid');
  assert.ok(expire_by >= before + 19 * 60 && expire_by <= before + 21 * 60, "about 20 minutes ahead, safely above Razorpay's 15-minute minimum");
});

test('Checkout: when Razorpay refuses, the user sees its message and Cloudflare Logs get status, code and description (no secrets)', async () => {
  const calls = fakeNetwork({
    '/auth/v1/user': () => Response.json(USER),
    '/rpc/reserve_payment_checkout': () => Response.json({ state: 'reserved' }),
    '/rpc/release_payment_checkout': () => new Response('null', { status: 200 }),
    'select=status,trial_ends_at': () => Response.json([]),
    'api.razorpay.com': () => Response.json({ error: { code: 'BAD_REQUEST_ERROR', description: 'Subscriptions are not enabled for this account' } }, { status: 400 }),
  });
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(JSON.stringify(args));
  let res;
  try {
    res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD' }, { authorization: 'Bearer jwt-token-123', 'cf-ipcountry': 'DE' }), env);
  } finally { console.error = originalError; }
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error, 'Subscriptions are not enabled for this account');
  assert.ok(calls.some((c) => c.url.includes('/rpc/release_payment_checkout')), 'the reservation is released so the user can try again at once');
  const log = logged.join('\n');
  for (const expected of ['400', 'BAD_REQUEST_ERROR', 'Subscriptions are not enabled for this account']) assert.ok(log.includes(expected), `the log should contain ${expected}`);
  for (const forbidden of [env.RAZORPAY_KEY_SECRET, env.RAZORPAY_KEY_ID, env.RAZORPAY_WEBHOOK_SECRET, 'jwt-token-123', USER.email, 'Basic ']) {
    assert.equal(log.includes(forbidden), false, `the log must not contain ${forbidden}`);
  }
});

test('Health shows razorpay_mode (test / live / unset, read from the key prefix) and gst_percent, and exposes no key or secret', async () => {
  const health = async (e) => (await worker.fetch(new Request('https://binglesignal.com/api/health'), e)).json();
  const testing = await health(env);   // key is rzp_test_1 and GST_PERCENT is not set
  assert.equal(testing.razorpay_mode, 'test');
  assert.equal(testing.gst_percent, 18, 'an empty GST_PERCENT means 18%: without a GSTIN it must be set to 0');
  const live = await health({ ...env, RAZORPAY_KEY_ID: 'rzp_live_AbC123', GST_PERCENT: '0' });
  assert.equal(live.razorpay_mode, 'live');
  assert.equal(live.gst_percent, 0);
  for (const hidden of ['rzp_live_AbC123', 'secret', 'hooksecret']) assert.equal(JSON.stringify(live).includes(hidden), false, hidden);
  assert.equal((await health({ ...env, RAZORPAY_KEY_ID: 'not-a-razorpay-key' })).razorpay_mode, 'unset');
  assert.equal((await health({})).razorpay_mode, 'unset');
});

test('The old one-time order routes are gone (404) and the health rails no longer mention them', async () => {
  const calls = fakeNetwork({ '/auth/v1/user': () => Response.json(USER) });
  for (const path of ['/api/create-order', '/api/verify-payment']) {
    assert.equal((await worker.fetch(post(path, {}, { authorization: 'Bearer jwt' }), env)).status, 404, path);
  }
  assert.equal(calls.some((c) => c.url.includes('api.razorpay.com') || c.url.includes('one_time')), false);
  const { rails } = await (await worker.fetch(new Request('https://binglesignal.com/api/health'), env)).json();
  assert.equal('razorpay_one_time_inr' in rails, false);
  const source = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /ONE_TIME_AMOUNT_PAISE|one_time_payment|rpc\.(release|finish|complete)_/);
});

// ===== No free trial =====
test('Migration 013 ends the free trial for new sign-ups and changes nothing already stored', async () => {
  const sql = await readFile(new URL('../../supabase/013_no_free_trial.sql', import.meta.url), 'utf8');
  assert.match(sql, /alter column status set default 'expired'/i);
  assert.match(sql, /alter column trial_ends_at set default now\(\)/i);
  assert.doesNotMatch(sql, /\b(update|delete|drop|insert)\b/i, 'people already in a trial keep it');
});

test('Checkout: a new account with no free trial is billed at once (no start_at); only an unused trial is postponed', async () => {
  const calls = fakeNetwork({
    '/auth/v1/user': () => Response.json(USER),
    '/rpc/reserve_payment_checkout': () => Response.json({ state: 'reserved' }),
    '/rpc/finish_payment_checkout': () => Response.json(true),
    // what a brand-new sign-up looks like after migration 013: "expired", with a trial that ends the moment it begins
    'select=status,trial_ends_at': () => Response.json([{ status: 'expired', trial_ends_at: new Date().toISOString() }]),
    'api.razorpay.com': () => Response.json({ id: 'sub_x', short_url: 'https://rzp.io/i/x' }),
  });
  const res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD' }, { authorization: 'Bearer jwt', 'cf-ipcountry': 'DE' }), env);
  assert.equal(res.status, 200);
  assert.equal('start_at' in subscriptionCall(calls).body, false, 'billing starts the moment they subscribe');
});

test('Sign-in and sign-up send the Turnstile token where Supabase looks for it (inside gotrue_meta_security)', async () => {
  const app = await readFile(new URL('../../public/app.js', import.meta.url), 'utf8');
  assert.equal(app.match(/gotrue_meta_security:\{captcha_token:captchaToken\}/g)?.length, 2, 'one for sign-up, one for sign-in');
  assert.doesNotMatch(app, /[,{]captcha_token:captchaToken\}\}\)/, 'a bare top-level captcha_token is ignored by Supabase ("no captcha_token found")');
});

// ===== Free trial: 7 days for every new sign-up; subscribing during it keeps the unused days =====
test('Migration 014 brings the 7-day trial back for new sign-ups, tells the app who has already subscribed, and touches no payment code', async () => {
  const sql = await readFile(new URL('../../supabase/014_free_trial_returns.sql', import.meta.url), 'utf8');
  assert.match(sql, /alter column status set default 'trialing'/i);
  assert.match(sql, /alter column trial_ends_at set default \(now\(\) \+ interval '7 days'\)/i);
  assert.match(sql, /'trial_subscribed'/, 'the app is told when someone has already subscribed during the trial');
  assert.match(sql, /grant execute on function public\.my_access\(\) to authenticated/i);
  assert.doesNotMatch(sql, /apply_payment_webhook/, 'payment handling is not redefined');
  assert.doesNotMatch(sql, /update public\.subscriptions s set\s+status = 'trialing'/i, 'nobody already stored is turned back into a trial');
});

test('Checkout: a trial that has already run out is billed at once (no start_at)', async () => {
  const calls = fakeNetwork({
    '/auth/v1/user': () => Response.json(USER),
    '/rpc/reserve_payment_checkout': () => Response.json({ state: 'reserved' }),
    '/rpc/finish_payment_checkout': () => Response.json(true),
    'select=status,trial_ends_at': () => Response.json([{ status: 'trialing', trial_ends_at: new Date(Date.now() - 3600e3).toISOString() }]),
    'api.razorpay.com': () => Response.json({ id: 'sub_late', short_url: 'https://rzp.io/i/late' }),
  });
  const res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD' }, { authorization: 'Bearer jwt', 'cf-ipcountry': 'DE' }), env);
  assert.equal(res.status, 200);
  assert.equal('start_at' in subscriptionCall(calls).body, false);
});

test('Checkout: someone who already subscribed during the trial cannot start a second subscription (no double billing)', async () => {
  const calls = fakeNetwork({
    '/auth/v1/user': () => Response.json(USER),
    '/rpc/reserve_payment_checkout': () => Response.json({ state: 'reserved' }),
    '/rpc/release_payment_checkout': () => Response.json(true),
    'select=status,trial_ends_at': () => Response.json([{ status: 'trialing', trial_ends_at: new Date(Date.now() + 2 * 86400e3).toISOString(), provider_subscription_id: 'sub_first' }]),
    'api.razorpay.com': () => Response.json({ id: 'sub_second', short_url: 'https://rzp.io/i/second' }),
  });
  const res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD' }, { authorization: 'Bearer jwt', 'cf-ipcountry': 'DE' }), env);
  assert.equal(res.status, 409);
  assert.equal(subscriptionCall(calls), undefined, 'Razorpay is never asked for a second subscription');
  assert.ok(calls.some((call) => call.url.includes('/rpc/release_payment_checkout')), 'the reservation is given back');
});
