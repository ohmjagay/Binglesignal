// Runs from the "Site health" workflow. Keeps the free 500 MB database from filling up and tells you before it does.
//   every run : reads the database size (db_health) and warns at 350 MB, fails at 430 MB so you get the email / Telegram message
//   once a day: prune_old_data() (deletes what nobody needs any more) and refresh_daily_rollup() (yesterday's numbers). Needs supabase/017_launch_hardening.sql.
import { pathToFileURL } from 'node:url';
import { supabaseRequest } from '../worker/src/supabase.js';

const MB = 1024 * 1024;
export async function maintenance(env, { daily = false, log = console.log } = {}) {
  const out = { notes: [], failed: false };
  const call = async (fn, body = {}) => {
    const res = await supabaseRequest(env, `/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(body) });
    if (res.status === 404) { out.notes.push(`${fn}: not installed yet (run supabase/017_launch_hardening.sql)`); return null; }
    if (!res.ok) throw new Error(`${fn} failed: ${res.status}`);
    return res.json().catch(() => null);
  };
  if (daily) {
    out.pruned = await call('prune_old_data');
    await call('refresh_daily_rollup');
  }
  const health = await call('db_health');
  if (health?.db_bytes) {
    out.db_mb = Math.round(health.db_bytes / MB);
    out.top = (health.top_tables || []).slice(0, 5).map((t) => `${t.table} ${Math.round(t.bytes / MB)} MB`);
    if (out.db_mb >= 430) { out.failed = true; log(`::error::DATABASE ${out.db_mb} MB of 500 MB: it turns read-only at the limit. Biggest: ${out.top.join(', ')}`); }
    else if (out.db_mb >= 350) log(`::warning::Database is ${out.db_mb} MB of the free 500 MB. Biggest: ${out.top.join(', ')}`);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) { console.log('Maintenance skipped: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set.'); }
  else maintenance(process.env, { daily: process.env.RUN_PRUNE === 'true' }).then((r) => { console.log(JSON.stringify(r)); if (r.failed) process.exitCode = 1; })
    .catch((error) => { console.error(error.message || error); process.exit(1); });
}
