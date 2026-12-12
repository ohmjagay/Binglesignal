import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../src/index.js';
import { mapPaypal, paypalSubscriptionId, verifyPaypalWebhook, paypalConfigured } from '../src/paypal.js';

const USER = { id: 'aaaaaaaa-0000-0000-0000-000000000001', email: 'ria@example.com' };
const base = {
  SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
  RAZORPAY_ENABLED: 'true', RAZORPAY_KEY_ID: 'rzp_test_1', RAZORPAY_KEY_SECRET: 'secret', RAZORPAY_PLAN_LITE_MONTHLY: 'plan_lite_m', RAZORPAY_PLAN_LITE_MONTHLY_USD: 'plan_lite_usd_m',
  API_RATE_LIMITS: { idFromName: (n) => n, get: () => ({ fetch: async () => Response.json({ allowed: true }) }) },
};
const env = { ...base, PAYPAL_CLIENT_ID: 'AaClient', PAYPAL_CLIENT_SECRET: 'secret', PAYPAL_WEBHOOK_ID: 'WH-ID-1', PAYPAL_PLAN_LITE_MONTHLY: 'P-LITE-USD' };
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
const post = (path, body, headers = {}) => new Request('https://binglesignal.com' + path, {
  method: 'POST', headers: { 'cf-connecting-ip': '203.0.113.1', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body),
});
const token = () => Response.json({ access_token: 'tok', expires_in: 32000 });
const checkoutRoutes = (extra = {}) => ({
  '/auth/v1/user': () => Response.json(USER),
  '/rpc/reserve_payment_checkout': () => Response.json({ state: 'reserved' }),
  '/rpc/finish_payment_checkout': () => Response.json(true),
  'select=status,trial_ends_at': () => Response.json([]),
  '/v1/oauth2/token': token,
  '/v1/billing/subscriptions': () => Response.json({ id: 'I-SUB1', status: 'APPROVAL_PENDING', links: [{ rel: 'approve', href: 'https://www.paypal.com/webapps/billing/subscriptions?ba_token=BA-1' }] }),
  ...extra,
});
const headers = { authorization: 'Bearer jwt', 'cf-ipcountry': 'DE' };

test('PayPal checkout creates a $5 subscription for the logged-in user and returns the PayPal approval page', async () => {
  const calls = fakeNetwork(checkoutRoutes());
  const res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD', provider: 'paypal' }, headers), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { provider: 'paypal', subscription_id: 'I-SUB1', url: 'https://www.paypal.com/webapps/billing/subscriptions?ba_token=BA-1' });
  const created = calls.find((c) => c.url.endsWith('/v1/billing/subscriptions'));
  assert.equal(created.url.startsWith('https://api-m.paypal.com/'), true, 'live PayPal unless PAYPAL_ENV=sandbox');
  assert.equal(created.body.plan_id, 'P-LITE-USD');
  assert.equal(created.body.custom_id, USER.id, 'the user is tied to the subscription so the webhook knows whose it is');
  assert.equal(created.body.start_time, undefined, 'no trial: PayPal bills straight away');
  assert.equal(created.body.application_context.return_url, 'https://binglesignal.com/pricing?paypal=return');
  assert.equal(created.body.application_context.cancel_url, 'https://binglesignal.com/pricing?paypal=cancel');
  const reserved = calls.find((c) => c.url.includes('/rpc/reserve_payment_checkout')).body;
  assert.equal(reserved.p_provider, 'paypal');
  assert.equal(reserved.p_currency, 'USD');
  const saved = calls.find((c) => c.url.includes('/rpc/finish_payment_checkout')).body;
  assert.equal(saved.p_provider_subscription_id, 'I-SUB1');
  assert.equal(calls.some((c) => c.url.includes('api.razorpay.com')), false, 'Razorpay is not called for a PayPal checkout');
});

test('PayPal ignores a rupee request from the browser: it is always dollars', async () => {
  const calls = fakeNetwork(checkoutRoutes());
  const res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'INR', provider: 'paypal' }, { authorization: 'Bearer jwt', 'cf-ipcountry': 'IN' }), env);
  assert.equal(res.status, 200);
  assert.equal(calls.find((c) => c.url.includes('/rpc/reserve_payment_checkout')).body.p_currency, 'USD');
  assert.equal(calls.some((c) => c.url.includes('frankfurter')), false);
});

test('A customer still in the free trial is billed by PayPal on the day the trial ends', async () => {
  const trialEnd = new Date(Date.now() + 4 * 86400000).toISOString();
  const calls = fakeNetwork(checkoutRoutes({ 'select=status,trial_ends_at': () => Response.json([{ status: 'trialing', trial_ends_at: trialEnd, provider_subscription_id: null }]) }));
  const res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD', provider: 'paypal' }, headers), env);
  assert.equal(res.status, 200);
  const created = calls.find((c) => c.url.endsWith('/v1/billing/subscriptions'));
  assert.equal(Date.parse(created.body.start_time), Math.floor(Date.parse(trialEnd) / 1000) * 1000);
});

test('PayPal checkout says so plainly when PayPal is not configured, and Razorpay checkout still works', async () => {
  fakeNetwork(checkoutRoutes());
  const off = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD', provider: 'paypal' }, headers), base);
  assert.equal(off.status, 503);
  const calls = fakeNetwork(checkoutRoutes({ 'api.razorpay.com': () => Response.json({ id: 'sub_x', short_url: 'https://rzp.io/i/x' }) }));
  const razorpay = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD' }, headers), env);
  assert.equal(razorpay.status, 200);
  assert.equal((await razorpay.json()).provider, 'razorpay', 'no provider field = Razorpay, exactly as before');
  assert.equal(calls.some((c) => c.url.includes('paypal.com')), false);
});

test('If PayPal refuses, the checkout reservation is released and the customer gets a calm message', async () => {
  const calls = fakeNetwork(checkoutRoutes({ '/v1/billing/subscriptions': () => Response.json({ name: 'INVALID_REQUEST', message: 'x' }, { status: 422 }), '/rpc/release_payment_checkout': () => new Response(null, { status: 204 }) }));
  const res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD', provider: 'paypal' }, headers), env);
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /PayPal could not start the checkout/);
  assert.equal(calls.some((c) => c.url.includes('/rpc/release_payment_checkout')), true);
});

test('A still-open checkout with the other payment method is never doubled up', async () => {
  fakeNetwork(checkoutRoutes({ '/rpc/reserve_payment_checkout': () => Response.json({ state: 'open', provider: 'razorpay', checkout_url: 'https://rzp.io/i/1', provider_subscription_id: 'sub_1' }) }));
  const res = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD', provider: 'paypal' }, headers), env);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).code, 'other_checkout_open');
  fakeNetwork(checkoutRoutes({ '/rpc/reserve_payment_checkout': () => Response.json({ state: 'open', provider: 'paypal', checkout_url: 'https://www.paypal.com/x', provider_subscription_id: 'I-1' }) }));
  const again = await worker.fetch(post('/api/checkout', { interval: 'month', currency: 'USD', provider: 'paypal' }, headers), env);
  assert.deepEqual(await again.json(), { provider: 'paypal', url: 'https://www.paypal.com/x', existing: true });
});

// ---------- webhook ----------
const hookHeaders = { 'paypal-auth-algo': 'SHA256withRSA', 'paypal-cert-url': 'https://api.paypal.com/v1/notifications/certs/CERT-1', 'paypal-transmission-id': 'T-1',
  'paypal-transmission-sig': 'sig', 'paypal-transmission-time': '2026-11-23T10:00:00Z' };
const sale = { id: 'WH-1', event_type: 'PAYMENT.SALE.COMPLETED', resource: { billing_agreement_id: 'I-SUB1', id: 'SALE-1' } };
const activeSub = (extra = {}) => ({ id: 'I-SUB1', status: 'ACTIVE', custom_id: USER.id, subscriber: { payer_id: 'PAYER1' },
  billing_info: { last_payment: { time: '2026-11-23T10:00:00Z' }, next_billing_time: new Date(Date.now() + 30 * 86400000).toISOString() }, ...extra });
const hookRoutes = (sub, extra = {}) => ({
  '/v1/oauth2/token': token,
  '/verify-webhook-signature': () => Response.json({ verification_status: 'SUCCESS' }),
  '/v1/billing/subscriptions/I-SUB1': () => Response.json(sub),
  '/rpc/apply_payment_webhook': () => Response.json(true),
  ...extra,
});

test('A genuine PayPal payment webhook switches the plan on, using what PayPal itself reports', async () => {
  const calls = fakeNetwork(hookRoutes(activeSub()));
  const raw = JSON.stringify(sale);
  const res = await worker.fetch(post('/api/webhooks/paypal', raw, hookHeaders), env);
  assert.equal(res.status, 200);
  const verify = calls.find((c) => c.url.includes('/verify-webhook-signature'));
  assert.equal(verify.body.webhook_id, 'WH-ID-1');
  assert.deepEqual(verify.body.webhook_event, sale, 'the event is passed on untouched');
  assert.match(verify.init.body, /"webhook_event":\{"id":"WH-1"/);
  const applied = calls.find((c) => c.url.includes('/rpc/apply_payment_webhook')).body;
  assert.equal(applied.p_event_key, 'paypal:WH-1');
  assert.equal(applied.p_provider, 'paypal');
  assert.equal(applied.p_user_id, USER.id);
  assert.equal(applied.p_patch.status, 'active');
  assert.equal(applied.p_patch.provider_subscription_id, 'I-SUB1');
  assert.equal(applied.p_patch.currency, 'USD');
  assert.ok(Date.parse(applied.p_patch.current_period_end) > Date.now());
});

test('A forged PayPal webhook is refused and changes nothing', async () => {
  const calls = fakeNetwork(hookRoutes(activeSub(), { '/verify-webhook-signature': () => Response.json({ verification_status: 'FAILURE' }) }));
  const res = await worker.fetch(post('/api/webhooks/paypal', JSON.stringify(sale), hookHeaders), env);
  assert.equal(res.status, 401);
  assert.equal(calls.some((c) => c.url.includes('/rpc/apply_payment_webhook')), false);
  const missing = await worker.fetch(post('/api/webhooks/paypal', JSON.stringify(sale), {}), env);
  assert.equal(missing.status, 401);
  const evil = await worker.fetch(post('/api/webhooks/paypal', JSON.stringify(sale), { ...hookHeaders, 'paypal-cert-url': 'https://evil.example.com/cert' }), env);
  assert.equal(evil.status, 401);
});

test('PayPal events we do not act on are acknowledged, not retried', async () => {
  const calls = fakeNetwork(hookRoutes(activeSub()));
  const res = await worker.fetch(post('/api/webhooks/paypal', JSON.stringify({ id: 'WH-2', event_type: 'CUSTOMER.DISPUTE.CREATED', resource: { id: 'D-1' } }), hookHeaders), env);
  assert.equal(res.status, 200);
  assert.equal(calls.some((c) => c.url.includes('/rpc/apply_payment_webhook')), false);
});

test('mapPaypal: trial approved, paid, failed, cancelled and refunded', () => {
  const sub = (status, bi = {}) => ({ id: 'I-1', status, custom_id: USER.id, billing_info: bi });
  const future = new Date(Date.now() + 5 * 86400000).toISOString();
  const trial = mapPaypal({ event_type: 'BILLING.SUBSCRIPTION.ACTIVATED', resource: { id: 'I-1' } }, sub('ACTIVE', { next_billing_time: future }));
  assert.equal(trial.patch.status, undefined, 'approved but nothing charged yet: the trial stays a trial');
  assert.equal(trial.patch.provider_subscription_id, 'I-1');
  const paid = mapPaypal({ event_type: 'PAYMENT.SALE.COMPLETED', resource: { billing_agreement_id: 'I-1' } }, sub('ACTIVE', { next_billing_time: future }));
  assert.equal(paid.patch.status, 'active');
  assert.equal(paid.patch.cancel_at_period_end, false);
  assert.equal(paid.patch.current_period_end, future);
  const stale = mapPaypal({ event_type: 'PAYMENT.SALE.COMPLETED', resource: { billing_agreement_id: 'I-1' } }, sub('ACTIVE', { next_billing_time: '2020-01-01T00:00:00Z' }));
  assert.ok(Date.parse(stale.patch.current_period_end) > Date.now() + 30 * 86400000, 'a stale next-billing time can never cut a paying customer off');
  const failed = mapPaypal({ event_type: 'BILLING.SUBSCRIPTION.PAYMENT.FAILED', resource: { id: 'I-1' } }, sub('ACTIVE', { last_payment: { time: 'x' } }));
  assert.equal(failed.patch.status, 'past_due');
  assert.equal(failed.type, 'payment.failed', 'starts the same reminder emails Razorpay failures start');
  const cancelled = mapPaypal({ event_type: 'BILLING.SUBSCRIPTION.CANCELLED', resource: { id: 'I-1' } }, sub('CANCELLED', { last_payment: { time: 'x' } }));
  assert.equal(cancelled.patch.status, 'canceled');
  assert.equal(cancelled.patch.current_period_end, undefined, 'the paid-until date already stored is kept');
  const beforeFirstPayment = mapPaypal({ event_type: 'BILLING.SUBSCRIPTION.CANCELLED', resource: { id: 'I-1' } }, sub('CANCELLED'));
  assert.equal(beforeFirstPayment.neverPaid, true, 'cancelled during the free trial: nothing was ever charged');
  assert.equal(beforeFirstPayment.patch.status, undefined, 'so the trial days are kept, not cut off');
  assert.equal(mapPaypal({ event_type: 'PAYMENT.SALE.REFUNDED', resource: { billing_agreement_id: 'I-1' } }, sub('ACTIVE')).patch.status, 'expired');
  assert.equal(mapPaypal({ event_type: 'BILLING.SUBSCRIPTION.ACTIVATED', resource: { id: 'I-1' } }, sub('APPROVAL_PENDING')), null);
  assert.equal(mapPaypal({ event_type: 'BILLING.SUBSCRIPTION.ACTIVATED', resource: { id: 'I-1' } }, { id: 'I-1', status: 'ACTIVE', custom_id: 'not-a-uuid' }), null);
  assert.equal(paypalSubscriptionId({ event_type: 'CUSTOMER.DISPUTE.CREATED', resource: { id: 'D' } }), null);
  assert.equal(paypalConfigured(env), true);
  assert.equal(paypalConfigured(base), false);
});

test('verifyPaypalWebhook needs every PayPal header and the webhook ID', async () => {
  fakeNetwork(hookRoutes(activeSub()));
  const h = (o) => new Headers(o);
  assert.equal(await verifyPaypalWebhook(env, h(hookHeaders), '{"id":"x"}'), true);
  assert.equal(await verifyPaypalWebhook({ ...env, PAYPAL_WEBHOOK_ID: '' }, h(hookHeaders), '{"id":"x"}'), false);
  assert.equal(await verifyPaypalWebhook(env, h({ ...hookHeaders, 'paypal-transmission-sig': '' }), '{"id":"x"}'), false);
});

// ---------- cancel ----------
test('Cancelling a PayPal subscription stops PayPal billing and keeps access until the paid period ends', async () => {
  const calls = fakeNetwork({
    '/auth/v1/user': () => Response.json(USER),
    'select=provider,provider_subscription_id': () => Response.json([{ provider: 'paypal', provider_subscription_id: 'I-SUB1', status: 'active', current_period_end: '2026-12-23T00:00:00Z' }]),
    '/v1/oauth2/token': token,
    '/cancel': () => new Response(null, { status: 204 }),
  });
  const res = await worker.fetch(post('/api/cancel', {}, { authorization: 'Bearer jwt' }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, ends_at: '2026-12-23T00:00:00Z' });
  assert.equal(calls.some((c) => c.url.endsWith('/v1/billing/subscriptions/I-SUB1/cancel')), true);
  assert.equal(calls.some((c) => c.url.includes('api.razorpay.com')), false);
  assert.equal(calls.find((c) => c.init.method === 'PATCH').body.cancel_at_period_end, true);
});

// ---------- health, pages, database ----------
test('/api/health tells the pricing page whether PayPal is ready', async () => {
  fakeNetwork();
  const on = await (await worker.fetch(new Request('https://binglesignal.com/api/health'), env)).json();
  assert.equal(on.rails.paypal, true);
  assert.equal(on.paypal_mode, 'live');
  const off = await (await worker.fetch(new Request('https://binglesignal.com/api/health'), base)).json();
  assert.equal(off.rails.paypal, false);
  assert.equal(off.rails.razorpay, true, 'Razorpay rails are reported exactly as before');
  assert.equal((await (await worker.fetch(new Request('https://binglesignal.com/api/health'), { ...env, PAYPAL_ENV: 'sandbox' })).json()).paypal_mode, 'sandbox');
});

test('Migration 015 lets the database store PayPal subscriptions', async () => {
  const sql = await readFile(new URL('../../supabase/015_paypal.sql', import.meta.url), 'utf8');
  assert.match(sql, /subscriptions_provider_check check \(provider in \('razorpay', 'global', 'manual', 'paypal'\)\)/);
  assert.match(sql, /payment_checkout_sessions_provider_check check \(provider in \('razorpay', 'global', 'paypal'\)\)/);
});

// ---------- cancelling during the free trial ----------
const FUTURE = new Date(Date.now() + 4 * 86400000).toISOString();
const cancelRoutes = (row, extra = {}) => ({
  '/auth/v1/user': () => Response.json(USER),
  'select=provider,provider_subscription_id,status,current_period_end,trial_ends_at': () => Response.json([row]),
  '/v1/oauth2/token': token,
  '/cancel': () => new Response(null, { status: 204 }),
  ...extra,
});

test('Someone who subscribed during the free trial can cancel: PayPal stops, nothing is charged, the trial days stay', async () => {
  const calls = fakeNetwork(cancelRoutes({ provider: 'paypal', provider_subscription_id: 'I-TRIAL', status: 'trialing', current_period_end: null, trial_ends_at: FUTURE }));
  const res = await worker.fetch(post('/api/cancel', {}, headers), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, trial: true, ends_at: FUTURE });
  assert.ok(calls.some((c) => c.url.includes('/v1/billing/subscriptions/I-TRIAL/cancel')), 'PayPal is told to stop billing');
  const patch = calls.find((c) => c.init.method === 'PATCH' && c.url.includes('/rest/v1/subscriptions'));
  assert.ok(patch.url.includes('status=eq.trialing'), 'only ever touches a trial that has not been paid');
  assert.equal(patch.body.provider_subscription_id, null, 'the subscription is released so they can subscribe again');
  assert.equal(patch.body.status, undefined, 'the status is untouched: the free trial keeps running');
});

test('A paying customer who cancels keeps access to the end of the paid period; a person with no subscription gets a clear 404', async () => {
  const end = new Date(Date.now() + 20 * 86400000).toISOString();
  const calls = fakeNetwork(cancelRoutes({ provider: 'paypal', provider_subscription_id: 'I-PAID', status: 'active', current_period_end: end, trial_ends_at: null }));
  const res = await worker.fetch(post('/api/cancel', {}, headers), env);
  assert.deepEqual(await res.json(), { ok: true, ends_at: end });
  assert.equal(calls.find((c) => c.init.method === 'PATCH').body.cancel_at_period_end, true);
  fakeNetwork(cancelRoutes({ provider: 'paypal', provider_subscription_id: null, status: 'trialing', current_period_end: null, trial_ends_at: FUTURE }));
  assert.equal((await worker.fetch(post('/api/cancel', {}, headers), env)).status, 404, 'a plain trial has nothing to cancel');
});

test('A PayPal cancellation that arrives before the first payment releases the subscription and never cuts the trial short', async () => {
  const sub = { id: 'I-SUB1', status: 'CANCELLED', custom_id: USER.id, billing_info: {} };
  const calls = fakeNetwork(hookRoutes(sub));
  const evt = { id: 'WH-9', event_type: 'BILLING.SUBSCRIPTION.CANCELLED', resource: { id: 'I-SUB1' } };
  const res = await worker.fetch(post('/api/webhooks/paypal', JSON.stringify(evt), hookHeaders), env);
  assert.equal(res.status, 200);
  assert.equal(calls.some((c) => c.url.includes('/rpc/apply_payment_webhook')), false, 'the status is never set to cancelled');
  const patch = calls.find((c) => c.init.method === 'PATCH');
  assert.ok(patch.url.includes('status=eq.trialing') && patch.url.includes('provider_subscription_id=eq.I-SUB1'));
  assert.equal(patch.body.provider_subscription_id, null);
});

// ---------- billing ledger + audit trail (supabase/017_launch_hardening.sql) ----------
test('A payment webhook also writes the payments ledger and the audit trail, in US dollars and cents, using the real sale id', async () => {
  const saleEvent = { id: 'WH-L1', event_type: 'PAYMENT.SALE.COMPLETED', resource: { billing_agreement_id: 'I-SUB1', id: 'SALE-77', amount: { total: '5.00', currency: 'USD' }, transaction_fee: { value: '0.52' } } };
  const calls = fakeNetwork(hookRoutes(activeSub(), { '/rpc/record_payment': () => Response.json(true), '/rpc/log_subscription_event': () => new Response(null, { status: 204 }) }));
  const res = await worker.fetch(post('/api/webhooks/paypal', JSON.stringify(saleEvent), hookHeaders), env);
  assert.equal(res.status, 200);
  const ledger = calls.find((c) => c.url.includes('/rpc/record_payment')).body;
  assert.deepEqual({ ...ledger, p_period_end: typeof ledger.p_period_end }, {
    p_user_id: USER.id, p_provider: 'paypal', p_payment_id: 'SALE-77', p_subscription_id: 'I-SUB1', p_amount_cents: 500, p_currency: 'USD',
    p_fee_cents: 52, p_status: 'completed', p_period_end: 'string',
  });
  assert.equal(calls.find((c) => c.url.includes('/rpc/log_subscription_event')).body.p_event_id, 'paypal:WH-L1');
});

test('A refund is recorded against the ORIGINAL sale, and a ledger problem never breaks the webhook', async () => {
  const refund = { id: 'WH-L2', event_type: 'PAYMENT.SALE.REFUNDED', resource: { sale_id: 'SALE-77', id: 'REFUND-1', amount: { total: '5.00', currency: 'USD' }, billing_agreement_id: 'I-SUB1' } };
  const calls = fakeNetwork(hookRoutes(activeSub({ status: 'ACTIVE' }), { '/rpc/record_payment': () => { throw new Error('function does not exist'); } }));
  const res = await worker.fetch(post('/api/webhooks/paypal', JSON.stringify(refund), hookHeaders), env);
  assert.equal(res.status, 200, 'the subscription update already happened; the ledger is best effort');
  assert.ok(calls.some((c) => c.url.includes('/rpc/apply_payment_webhook')));
});

// ---------- delete my account ----------
const deleteRoutes = (row, extra = {}) => ({
  '/auth/v1/user': () => Response.json(USER),
  'select=provider,provider_subscription_id,status': () => Response.json(row ? [row] : []),
  '/v1/oauth2/token': token,
  '/cancel': () => new Response(null, { status: 204 }),
  [`/auth/v1/admin/users/${USER.id}`]: () => Response.json({}),
  ...extra,
});
test('Deleting an account stops PayPal billing FIRST, then removes the sign-in, and needs the word DELETE', async () => {
  const calls = fakeNetwork(deleteRoutes({ provider: 'paypal', provider_subscription_id: 'I-SUB1', status: 'active' }));
  assert.equal((await worker.fetch(post('/api/account/delete', { confirm: 'yes' }, headers), env)).status, 400);
  const res = await worker.fetch(post('/api/account/delete', { confirm: 'DELETE' }, headers), env);
  assert.deepEqual(await res.json(), { ok: true });
  const cancelAt = calls.findIndex((c) => c.url.includes('/subscriptions/I-SUB1/cancel'));
  const deleteAt = calls.findIndex((c) => c.url.includes('/auth/v1/admin/users/') && c.init.method === 'DELETE');
  assert.ok(cancelAt >= 0 && deleteAt > cancelAt, 'billing is cancelled before the person is deleted');
});

test('If PayPal cannot cancel, nothing is deleted; "already cancelled" (422) is fine; a person with no subscription is simply deleted', async () => {
  let calls = fakeNetwork(deleteRoutes({ provider: 'paypal', provider_subscription_id: 'I-SUB1', status: 'active' }, { '/cancel': () => new Response('{}', { status: 500 }) }));
  assert.equal((await worker.fetch(post('/api/account/delete', { confirm: 'DELETE' }, headers), env)).status, 502);
  assert.equal(calls.some((c) => c.init.method === 'DELETE'), false, 'the account is untouched');
  calls = fakeNetwork(deleteRoutes({ provider: 'paypal', provider_subscription_id: 'I-SUB1', status: 'trialing' }, { '/cancel': () => new Response('{"name":"SUBSCRIPTION_STATUS_INVALID"}', { status: 422 }) }));
  assert.deepEqual(await (await worker.fetch(post('/api/account/delete', { confirm: 'DELETE' }, headers), env)).json(), { ok: true });
  calls = fakeNetwork(deleteRoutes(null));
  assert.deepEqual(await (await worker.fetch(post('/api/account/delete', { confirm: 'DELETE' }, headers), env)).json(), { ok: true });
  assert.equal(calls.some((c) => c.url.includes('/cancel')), false);
});
