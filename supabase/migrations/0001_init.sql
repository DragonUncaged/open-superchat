-- 0001_init.sql — OpenSuperChat initial schema (technical-design.md §4, §6, §9.2)

create extension if not exists pgcrypto;

create table if not exists profiles (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id),
  handle        text unique,
  display_name  text not null,
  tagline       text,
  avatar_url    text,
  currency      text not null default 'INR',
  razorpay_key_id text,                                -- publishable, safe on client
  preset_amounts int[] default '{40,100,500,1000,2000,5000}',
  min_amount    int not null default 29,               -- major units (₹)
  moderation_mode text not null default 'auto'
    check (moderation_mode in ('auto','approve','hold_below')),
  hold_below_amount int default 0,
  fee_percent   numeric not null default 2.0,          -- for net-after-fee estimate
  is_live       boolean default false,
  overlay_settings jsonb default '{}'::jsonb,
  created_at    timestamptz default now()
);

-- Dashboard access allowlist: the 1-3 people who may ever log in (single-tenant)
create table if not exists admins (
  email      text primary key,
  created_at timestamptz default now()
);

-- Amount -> tier (seeded with the 8 defaults from §6; editable per creator)
create table if not exists tiers (
  id          serial primary key,
  profile_id  uuid references profiles(id) on delete cascade,
  name        text not null,          -- 'Blue' ... 'Deep Red'
  color       text not null,          -- hex
  min_amount  int not null,           -- inclusive lower bound (₹)
  max_message int not null,           -- char limit
  pin_seconds int not null            -- 0 = until dismissed
);

create table if not exists superchats (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid references profiles(id) on delete cascade,
  sender_name   text,                 -- null => Anonymous
  message       text,
  amount        int not null,         -- MINOR units (paise) — store what Razorpay uses
  currency      text not null default 'INR',
  tier_name     text,
  tier_color    text,
  razorpay_order_id   text,
  razorpay_payment_id text unique,    -- unique => webhook idempotency
  razorpay_fee  int,                  -- paise, from webhook if available (real net)
  status        text not null default 'created'
    check (status in ('created','paid','approved','shown','hidden','refunded','failed')),
  is_anonymous  boolean default false,
  created_at    timestamptz default now(),
  paid_at       timestamptz,
  shown_at      timestamptz
);
create index if not exists superchats_profile_created_idx on superchats (profile_id, created_at desc);
create index if not exists superchats_profile_status_paid_idx on superchats (profile_id, status, paid_at);

create table if not exists goals (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references profiles(id) on delete cascade,
  title text not null,
  target_amount int not null,         -- ₹
  current_amount int not null default 0,
  color text,
  is_active boolean default true,
  created_at timestamptz default now()
);

-- RLS: dashboard reads/writes are gated by the admins allowlist (§9.2).
-- The app's server routes connect as the postgres role (bypasses RLS) after
-- payment verification; the overlay is pushed via Realtime Broadcast, so no
-- anon policies exist at all.
alter table profiles   enable row level security;
alter table admins     enable row level security;
alter table tiers      enable row level security;
alter table superchats enable row level security;
alter table goals      enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'superchats' and policyname = 'admins all superchats') then
    create policy "admins all superchats" on superchats for all
      using ((auth.jwt() ->> 'email') in (select email from admins))
      with check ((auth.jwt() ->> 'email') in (select email from admins));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'profiles' and policyname = 'admins all profiles') then
    create policy "admins all profiles" on profiles for all
      using ((auth.jwt() ->> 'email') in (select email from admins))
      with check ((auth.jwt() ->> 'email') in (select email from admins));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'tiers' and policyname = 'admins all tiers') then
    create policy "admins all tiers" on tiers for all
      using ((auth.jwt() ->> 'email') in (select email from admins))
      with check ((auth.jwt() ->> 'email') in (select email from admins));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'goals' and policyname = 'admins all goals') then
    create policy "admins all goals" on goals for all
      using ((auth.jwt() ->> 'email') in (select email from admins))
      with check ((auth.jwt() ->> 'email') in (select email from admins));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'admins' and policyname = 'admins read admins') then
    create policy "admins read admins" on admins for select
      using ((auth.jwt() ->> 'email') in (select email from admins));
  end if;
end $$;

-- ── Seeds ──────────────────────────────────────────────────────────────────

-- NO admin is seeded on purpose. `admins` is the dashboard allowlist, so any
-- email hard-coded here would be a standing backdoor into every deployment
-- that ever runs this file. Claim a fresh install by setting
-- BOOTSTRAP_ADMIN_EMAIL in the environment and signing up once at /login —
-- /api/auth/signup only honours that variable while `admins` is still empty
-- (see 0006_drop_seeded_admin.sql for the removal of the old seeded row).

-- Placeholder creator profile so the tip page and the tier ladder below have
-- something to hang off. Edit it from Dashboard → Settings; the Razorpay key
-- comes from NEXT_PUBLIC_RAZORPAY_KEY_ID, never from this row.
insert into profiles (handle, display_name, tagline, currency, preset_amounts, min_amount, is_live)
select null, 'Creator', null, 'INR', '{40,100,500,1000,2000,5000}', 29, false
where not exists (select 1 from profiles);

-- The 8-tier YouTube-style ladder (§6)
insert into tiers (profile_id, name, color, min_amount, max_message, pin_seconds)
select p.id, t.name, t.color, t.min_amount, t.max_message, t.pin_seconds
from profiles p,
     (values
       ('Blue',       '#2196F3',     29,  50,   15),
       ('Light Blue', '#00B8D4',     80, 100,   30),
       ('Green',      '#00C853',    200, 150,  120),
       ('Yellow',     '#FFC400',    450, 200,  300),
       ('Orange',     '#FF6D00',   1000, 225,  600),
       ('Magenta',    '#F50057',   2000, 250, 1800),
       ('Red',        '#D50000',   5000, 270, 3600),
       ('Deep Red',   '#B71C1C',  10000, 350,    0)
     ) as t(name, color, min_amount, max_message, pin_seconds)
where not exists (select 1 from tiers where tiers.profile_id = p.id);
