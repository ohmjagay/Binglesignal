-- 016: Featured 15 Minutes.
-- Run once in the Supabase SQL editor (safe to run again). Run it BEFORE deploying the new Worker if you can; the Worker and the ingest job
-- also keep working if it has not been run yet (they fall back to the older columns), they just cannot use the new personalization.

-- 1. What the reader tells us about their work, used to rank and to explain "why it matters to you".
alter table public.user_profile_v2
  add column if not exists city text not null default '',
  add column if not exists state text not null default '',
  add column if not exists sector text not null default '',
  add column if not exists decisions text[] not null default '{}',
  add column if not exists depth text not null default 'balanced',
  add column if not exists cadence text[] not null default '{morning,evening}',
  add column if not exists never_show text[] not null default '{}',
  add column if not exists last_brief_at timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'user_profile_v2_depth_check') then
    alter table public.user_profile_v2 add constraint user_profile_v2_depth_check check (depth in ('headlines', 'balanced', 'context'));
  end if;
end $$;

-- 2. New readers default to the United States and Eastern time (existing rows are left as they are).
alter table public.user_profile_v2 alter column region set default 'US';
alter table public.user_profile_v2 alter column timezone set default 'America/New_York';

-- 3. One "why it matters" sentence per kind of reader (founder, engineer, investor, policy, executive), written once per story from public
--    article text only and shared by everyone. No account data is sent to the AI provider.
alter table public.story_notes add column if not exists role_impacts jsonb;
