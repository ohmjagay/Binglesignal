// Nightly safety net for PayPal. Webhooks are the fast path; if one is ever lost (the Worker was over its free quota, PayPal could not reach it for days),
// a paying customer could stay locked out, or a cancelled one keep access. This reads every PayPal subscription that could still change straight from PayPal
// and corrects our copy through the SAME mapping and the SAME database function the webhook uses (so there is one source of truth, and it is idempotent).
// Needs repository secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET (and, for the sandbox only, PAYPAL_ENV=sandbox).
import { pathToFileURL } from 'node:url';
import { appendFileSync } from 'node:fs';
import { getPaypalSubscription, mapPaypal, PaypalError } from '../worker/src/paypal.js';
import { supabaseRequest } from '../worker/src/supabase.js';

// PayPal's current status -> the webhook event that would have told us about it.
const AS_EVENT = {
  ACTIVE: 'BILLING.SUBSCRIPTION.ACTIVATED',
  SUSPENDED: 'BILLING.SUBSCRIPTION.SUSPENDED',
  CANCELLED: 'BILLING.SUBSCRIPTION.CANCELLED',
  EXPIRED: 'BILLING.SUBSCRIPTION.EXPIRED',
};

const hoursApart = (a, b) => Math.abs(Date.parse(a || '') - Date.parse(b || '')) / 36e5;
export function drifted(row, patch) {
  if (patch.status && patch.status !== row.status) return `status ${row.status} -> ${patch.status}`;
  if (patch.current_period_end && !(hoursApart(patch.current_period_end, row.current_period_end) < 2)) return `paid-until ${row.current_period_end || 'none'} -> ${patch.current_period_end}`;
  return '';
}

export async function reconcilePaypal(env, { today = new Date().toISOString().slice(0, 10), log = () => {} } = {}) {
  const result = { checked: 0, fixed: 0, released: 0, errors: 0, skipped: 0, notes: [] };
  const res = await supabaseRequest(env, '/rest/v1/subscriptions?provider=eq.paypal&provider_subscription_id=not.is.null&status=in.(trialing,active,past_due,canceled)'
    + '&select=user_id,status,provider_subscription_id,current_period_end,trial_ends_at&limit=1000');
  if (!res.ok) throw new Error(`Supabase subscriptions read failed: ${res.status}`);
  const rows = await res.json();
  for (const row of rows) {
    if (row.status === 'canceled' && !(Date.parse(row.current_period_end || '') > Date.now())) { result.skipped++; continue; }   // paid period over: nothing can change
    result.checked++;
    let sub;
    try { sub = await getPaypalSubscription(env, row.provider_subscription_id); } catch (error) {
      if (error instanceof PaypalError && error.status === 404) { result.notes.push(`PayPal has no subscription ${row.provider_subscription_id} (user ${row.user_id})`); continue; }
      result.errors++; log(`could not read ${row.provider_subscription_id}: ${error?.message || error}`); continue;
    }
    const event_type = AS_EVENT[sub.status];
    if (!event_type) continue;                                         // APPROVAL_PENDING / APPROVED: nothing to reconcile yet
    const m = mapPaypal({ event_type, id: `reconcile-${today}`, resource: { id: sub.id } }, sub);
    if (!m) { result.errors++; log(`subscription ${sub.id} (${sub.status}) has no valid user id in PayPal's custom_id, so it cannot be matched`); continue; }
    if (m.who?.user_id && m.who.user_id !== row.user_id) { result.errors++; log(`subscription ${sub.id} belongs to ${m.who.user_id}, not ${row.user_id}`); continue; }
    if (m.neverPaid) {                                                  // cancelled during the free trial: release it, keep the trial days (same as the webhook)
      if (row.status !== 'trialing') continue;
      const r = await supabaseRequest(env, `/rest/v1/subscriptions?user_id=eq.${encodeURIComponent(row.user_id)}&status=eq.trialing&provider_subscription_id=eq.${encodeURIComponent(sub.id)}`,
        { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ provider_subscription_id: null, cancel_at_period_end: false, updated_at: new Date().toISOString() }) });
      if (r.ok) { result.released++; result.notes.push(`released trial subscription ${sub.id}`); } else result.errors++;
      continue;
    }
    const why = drifted(row, m.patch);
    if (!why) continue;
    const apply = await supabaseRequest(env, '/rest/v1/rpc/apply_payment_webhook', { method: 'POST', body: JSON.stringify({
      p_event_key: `paypal:reconcile:${sub.id}:${today}:${m.patch.status || 'period'}`, p_provider: 'paypal', p_type: `reconcile:${event_type}`, p_user_id: row.user_id, p_patch: m.patch,
    }) });
    if (apply.ok) { result.fixed++; result.notes.push(`fixed ${sub.id}: ${why}`); } else { result.errors++; log(`could not fix ${sub.id}: ${apply.status}`); }
  }
  return result;
}

async function main() {
  const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET'].filter((name) => !process.env[name]);
  if (missing.length) { console.log(`PayPal reconciliation is OFF until these repository secrets exist: ${missing.join(', ')} (repo -> Settings -> Secrets and variables -> Actions).`); return; }
  const result = await reconcilePaypal(process.env, { log: (line) => console.log(`::warning::${line}`) });
  console.log(JSON.stringify(result, null, 1));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### PayPal reconciliation\nchecked ${result.checked} · fixed ${result.fixed} · released ${result.released} · errors ${result.errors}\n\n${result.notes.map((n) => `- ${n}`).join('\n')}\n`);
  // A few fixes now and then are normal (a late webhook). Many fixes, or any error, means something is wrong: fail loudly so you get the email and the Telegram message.
  if (result.errors > 0 || result.fixed > 3) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error) => { console.error(error); process.exit(1); });
