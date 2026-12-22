-- 0008_creators.sql — many creators on one install (platform mode, step 2).
--
-- Until now `admins` was one allowlist for the whole install: anyone on it saw
-- the one dashboard. With more than one creator, access has to say WHOSE
-- dashboard, so it moves to `members`.
--
-- Safe to apply before deploying the code that needs it: nothing the previous
-- version reads or writes is changed. `admins` stays as it was on purpose.
-- Rolling the app back then lets in only the people who were on that list, not
-- every creator who has signed up since. New code never reads it.

-- Who may open which creator's dashboard. An email can be on several (a
-- moderator helping two streamers), so the key is the pair: with email alone,
-- adding someone to your dashboard would stop them having their own.
create table if not exists members (
  profile_id uuid not null references profiles(id) on delete cascade,
  email      text not null check (email = lower(email)),
  role       text not null default 'admin' check (role in ('admin', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (profile_id, email)
);
create index if not exists members_email_idx on members (email);

-- Today's members keep their access, to the creator they already manage. Only
-- into an empty table: re-running this must not let removed people back in.
insert into members (profile_id, email, role, created_at)
select home.id, lower(a.email), a.role, coalesce(a.created_at, now())
from admins a
cross join (select id from profiles order by created_at asc, id asc limit 1) home
where not exists (select 1 from members)
on conflict do nothing;

-- One page per account, enforced here so two quick clicks can't make two.
create unique index if not exists profiles_user_id_key on profiles (user_id) where user_id is not null;

-- Usernames a creator has moved on from. They keep pointing at that creator, so
-- nobody else can claim one and receive the viewers who still have the old link.
create table if not exists old_handles (
  handle      text primary key,
  profile_id  uuid not null references profiles(id) on delete cascade,
  released_at timestamptz not null default now()
);
create index if not exists old_handles_profile_idx on old_handles (profile_id, released_at desc);

-- Per-creator secrets, apart from `profiles` because that row is sent to the
-- dashboard, view-only members included.
create table if not exists creator_secrets (
  profile_id    uuid primary key references profiles(id) on delete cascade,
  overlay_token text unique
);

-- The Data API (PostgREST) gets nothing at all. The old policies let any member
-- read, and any admin write, every creator's rows; an admin could even have
-- backdated their profile to become the install's first creator, the one the
-- Razorpay keys in the environment pay. The app only uses the server's own
-- connection, which checks `members` on every request, so no policy is needed:
-- RLS on with no policy means no access.
do $$
declare
  t text;
  p record;
begin
  foreach t in array array['profiles', 'admins', 'members', 'tiers', 'superchats', 'goals',
                           'overlay_test_alerts', 'old_handles', 'creator_secrets'] loop
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('revoke all on table public.%I from public', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on table public.%I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on table public.%I from authenticated', t);
    end if;
  end loop;
end $$;

drop function if exists public.is_allowlisted();
drop function if exists public.is_dashboard_admin();
