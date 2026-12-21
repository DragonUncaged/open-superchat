-- 0007_overlay.sql — OBS overlay queue + moderation (milestone 6).
--
-- The overlay is a pull queue over `superchats`, not a Realtime broadcast: an
-- overlay page polls /api/overlay/poll, which moves the oldest 'approved' row
-- to 'shown' (stamping shown_at) and returns everything shown in the last few
-- seconds. See CLAUDE.md "Overlay" for why.
--
-- Purely additive. Nothing on the payment path (/api/orders, /api/verify,
-- /api/webhook) reads anything created here, so tipping keeps working on a
-- database where this migration has not been applied yet.

-- Creator took an alert off screen (or skipped it before it showed) without
-- hiding it from history. 'hidden' means moderated away; this is only "not on
-- screen any more".
alter table superchats
  add column if not exists dismissed_at timestamptz;

-- Every overlay poll asks "what was shown in the last 15 minutes". Without
-- this, that scans every 'shown' row the creator has ever received, every two
-- seconds, per open overlay.
create index if not exists superchats_profile_shown_idx
  on superchats (profile_id, shown_at desc)
  where shown_at is not null;

-- "Fire test Super Chat" from the dashboard. Deliberately NOT rows in
-- `superchats`: that table is the creator's money, and a fake row there would
-- have to be remembered and excluded by every earnings query ever written.
-- Rows are only read for ~30 seconds and are deleted after an hour.
create table if not exists overlay_test_alerts (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references profiles(id) on delete cascade,
  sender_name text,
  message     text not null default '',
  amount      int not null,           -- paise, like superchats.amount
  currency    text not null default 'INR',
  tier_name   text,
  tier_color  text,
  created_at  timestamptz not null default now()
);
create index if not exists overlay_test_alerts_profile_created_idx
  on overlay_test_alerts (profile_id, created_at desc);

-- Same allowlist model as every other table (0003): members read, admins
-- write. The app's server routes connect as the postgres role and bypass RLS.
alter table overlay_test_alerts enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'overlay_test_alerts'
      and policyname = 'members read overlay_test_alerts'
  ) then
    create policy "members read overlay_test_alerts" on public.overlay_test_alerts for select
      using (public.is_allowlisted());
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'overlay_test_alerts'
      and policyname = 'admins write overlay_test_alerts'
  ) then
    create policy "admins write overlay_test_alerts" on public.overlay_test_alerts for all
      using (public.is_dashboard_admin())
      with check (public.is_dashboard_admin());
  end if;
end $$;
