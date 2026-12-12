-- 017: launch hardening. Safe to run twice. Run it once in the Supabase SQL editor (Database -> SQL Editor -> paste -> Run).
--
-- 1) Closes the open door on the events table: any signed-in person could insert unlimited rows straight through Supabase's public API.
--    The Worker writes events with the server key, so nothing in the app needs that permission.
-- 2) Keeps the free 500 MB database from filling up: prune_old_data() deletes what nobody needs any more. It is scheduled daily with pg_cron when that
--    extension can be enabled here; otherwise the "Site health" GitHub workflow calls it every day, so either way it runs.
-- 3) A payments ledger (billing history and invoices), a subscription audit trail, and tiny daily usage counters (which features are used, and how much).
-- 4) db_health(): the size of the database and its biggest tables, so the health check can warn long before the 500 MB limit.
begin;

-- ---------- 1) events: no direct writes from the browser ----------
drop policy if exists "insert own events" on public.events;
revoke insert, update, delete on table public.events from anon, authenticated;
do $$ begin
  alter table public.events add constraint events_props_size check (pg_column_size(props) <= 2048) not valid;
exception when duplicate_object then null; end $$;
create index if not exists events_created_idx on public.events (created_at);
create index if not exists story_notes_created_idx on public.story_notes (created_at);
create index if not exists webhook_events_received_idx on public.webhook_events (received_at);

-- ---------- 2) retention ----------
create or replace function public.prune_old_data() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare n_events bigint; n_notes bigint; n_hooks bigint; n_jobs bigint; n_sessions bigint; n_editions bigint;
begin
  delete from public.events where created_at < now() - interval '60 days';                          get diagnostics n_events = row_count;
  delete from public.story_notes where created_at < now() - interval '21 days';                     get diagnostics n_notes = row_count;   -- story groups expire after 7 days
  delete from public.webhook_events where received_at < now() - interval '180 days';                get diagnostics n_hooks = row_count;
  delete from public.billing_email_jobs where state in ('sent', 'failed') and created_at < now() - interval '90 days'; get diagnostics n_jobs = row_count;
  delete from public.payment_checkout_sessions where state <> 'open' and updated_at < now() - interval '60 days';       get diagnostics n_sessions = row_count;
  delete from public.editions where created_at < now() - interval '14 days';                        get diagnostics n_editions = row_count;
  return jsonb_build_object('events', n_events, 'story_notes', n_notes, 'webhook_events', n_hooks, 'billing_email_jobs', n_jobs,
                            'checkout_sessions', n_sessions, 'editions', n_editions);
end $$;
revoke all on function public.prune_old_data() from public, anon, authenticated;
grant execute on function public.prune_old_data() to service_role;

-- ---------- 3a) payments ledger ----------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,       -- kept (without the link) if the person deletes their account: tax records
  provider text not null,
  provider_payment_id text not null,
  provider_subscription_id text,
  amount_cents integer,
  currency text,
  fee_cents integer,
  status text not null check (status in ('completed', 'refunded', 'reversed', 'failed')),
  paid_at timestamptz,
  refunded_at timestamptz,
  period_end timestamptz,
  invoice_no bigint generated always as identity,
  created_at timestamptz not null default now(),
  unique (provider, provider_payment_id)
);
create index if not exists payments_user_idx on public.payments (user_id, paid_at desc);
alter table public.payments enable row level security;
drop policy if exists "read own payments" on public.payments;
create policy "read own payments" on public.payments for select to authenticated using (user_id = (select auth.uid()));
revoke all on table public.payments from public, anon, authenticated;
grant select on table public.payments to authenticated;
grant all on table public.payments to service_role;

create or replace function public.record_payment(
  p_user_id uuid, p_provider text, p_payment_id text, p_subscription_id text,
  p_amount_cents integer, p_currency text, p_fee_cents integer, p_status text, p_period_end timestamptz default null
) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  insert into public.payments (user_id, provider, provider_payment_id, provider_subscription_id, amount_cents, currency, fee_cents, status, paid_at, refunded_at, period_end)
  values (p_user_id, p_provider, p_payment_id, p_subscription_id, p_amount_cents, p_currency, p_fee_cents, p_status,
          case when p_status = 'completed' then now() end,
          case when p_status in ('refunded', 'reversed') then now() end,
          p_period_end)
  on conflict (provider, provider_payment_id) do update set
    status = excluded.status,
    refunded_at = coalesce(public.payments.refunded_at, excluded.refunded_at),
    period_end = coalesce(excluded.period_end, public.payments.period_end);
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.record_payment(uuid, text, text, text, integer, text, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_payment(uuid, text, text, text, integer, text, integer, text, timestamptz) to service_role;

-- ---------- 3b) subscription audit trail: "why does this person have access?" ----------
create table if not exists public.subscription_events (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  provider_event_id text not null unique,
  event_type text not null,
  new_status text,
  created_at timestamptz not null default now()
);
create index if not exists subscription_events_user_idx on public.subscription_events (user_id, created_at desc);
alter table public.subscription_events enable row level security;      -- no policy = server only
revoke all on table public.subscription_events from public, anon, authenticated;
grant all on table public.subscription_events to service_role;

create or replace function public.log_subscription_event(p_user_id uuid, p_event_id text, p_event_type text, p_status text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.subscription_events (user_id, provider_event_id, event_type, new_status)
  values (p_user_id, p_event_id, left(p_event_type, 80), p_status)
  on conflict (provider_event_id) do nothing;
$$;
revoke all on function public.log_subscription_event(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.log_subscription_event(uuid, text, text, text) to service_role;

-- ---------- 3c) usage counters (counters, not logs) ----------
create table if not exists public.usage_counters (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default ((now() at time zone 'utc')::date),
  feature text not null check (char_length(feature) <= 24),
  action text not null check (char_length(action) <= 32),
  n integer not null default 0,
  primary key (user_id, day, feature, action)
);
create index if not exists usage_counters_day_idx on public.usage_counters (day, feature);
alter table public.usage_counters enable row level security;           -- no policy = server only
revoke all on table public.usage_counters from public, anon, authenticated;
grant all on table public.usage_counters to service_role;

create or replace function public.bump_usage(p_user_id uuid, p_feature text, p_action text, p_n integer default 1) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.usage_counters (user_id, day, feature, action, n)
  values (p_user_id, (now() at time zone 'utc')::date, left(p_feature, 24), left(p_action, 32), greatest(1, least(coalesce(p_n, 1), 500)))
  on conflict (user_id, day, feature, action) do update set n = public.usage_counters.n + greatest(1, least(coalesce(p_n, 1), 500));
$$;
revoke all on function public.bump_usage(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.bump_usage(uuid, text, text, integer) to service_role;

-- ---------- 3d) one row per day and metric: the numbers a founder reads ----------
create table if not exists public.daily_rollup (
  day date not null,
  metric text not null,
  value numeric not null,
  primary key (day, metric)
);
alter table public.daily_rollup enable row level security;             -- no policy = server only
revoke all on table public.daily_rollup from public, anon, authenticated;
grant all on table public.daily_rollup to service_role;

create or replace function public.refresh_daily_rollup(p_day date default ((now() at time zone 'utc')::date - 1)) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.daily_rollup (day, metric, value)
  select p_day, m.metric, m.value from (
    select 'signups'::text as metric, (select count(*) from auth.users where (created_at at time zone 'utc')::date = p_day)::numeric as value
    union all select 'active_users', (select count(distinct user_id) from public.usage_counters where day = p_day)
    union all select 'brief_users', (select count(distinct user_id) from public.usage_counters where day = p_day and feature = 'brief')
    union all select 'read_users', (select count(distinct user_id) from public.usage_counters where day = p_day and feature = 'read')
    union all select 'watch_users', (select count(distinct user_id) from public.usage_counters where day = p_day and feature = 'watch')
    union all select 'items_done', coalesce((select sum(n) from public.usage_counters where day = p_day and action = 'item_done'), 0)
    union all select 'briefs_completed', coalesce((select sum(n) from public.usage_counters where day = p_day and action = 'brief_completed'), 0)
    union all select 'checkouts_started', coalesce((select sum(n) from public.usage_counters where day = p_day and action = 'checkout_started'), 0)
    union all select 'subscriptions_active', (select count(*) from public.subscriptions where status = 'active')
    union all select 'subscriptions_trialing', (select count(*) from public.subscriptions where status = 'trialing')
    union all select 'subscriptions_past_due', (select count(*) from public.subscriptions where status = 'past_due')
    union all select 'revenue_cents', coalesce((select sum(amount_cents) from public.payments where status = 'completed' and (paid_at at time zone 'utc')::date = p_day), 0)
    union all select 'refunds_cents', coalesce((select sum(amount_cents) from public.payments where status in ('refunded', 'reversed') and (refunded_at at time zone 'utc')::date = p_day), 0)
  ) m
  on conflict (day, metric) do update set value = excluded.value;
end $$;
revoke all on function public.refresh_daily_rollup(date) from public, anon, authenticated;
grant execute on function public.refresh_daily_rollup(date) to service_role;

-- ---------- 4) database size, for the health check ----------
create or replace function public.db_health() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'top_tables', coalesce((select jsonb_agg(jsonb_build_object('table', t.relname, 'bytes', t.bytes) order by t.bytes desc)
                            from (select relname, pg_total_relation_size(relid) as bytes from pg_catalog.pg_statio_user_tables
                                  order by pg_total_relation_size(relid) desc limit 8) t), '[]'::jsonb));
$$;
revoke all on function public.db_health() from public, anon, authenticated;
grant execute on function public.db_health() to service_role;

commit;

-- ---------- 5) schedule the daily jobs when pg_cron is available (optional: the GitHub "Site health" workflow does the same every day) ----------
-- If this part prints a notice, open Database -> Extensions, switch pg_cron on, and run it again. Nothing above depends on it.
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron could not be enabled from here (%). Enable it in Database -> Extensions, then run this file again.', sqlerrm;
  end;
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('bs-prune-old-data', '17 3 * * *', 'select public.prune_old_data()');
    perform cron.schedule('bs-daily-rollup', '23 0 * * *', 'select public.refresh_daily_rollup()');
  end if;
exception when others then
  raise notice 'could not schedule the daily jobs (%). They also run from the Site health workflow, so nothing is lost.', sqlerrm;
end $$;
