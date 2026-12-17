-- 018: morning and evening brief times. Safe to run twice. Run it in the Supabase SQL editor.
-- Each person saves { morning: { on, time, minutes }, evening: { on, time, minutes } } in their own time zone. Until this is run the app still works:
-- the times simply are not saved, and everyone gets the default 7:00 AM and 6:00 PM briefs.
alter table public.user_profile_v2 add column if not exists brief_slots jsonb;
