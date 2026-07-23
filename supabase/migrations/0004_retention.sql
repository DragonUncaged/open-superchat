-- 0004_retention.sql — configurable superchat retention policy.
-- Lets a creator cap stored history by row count or age, or keep everything.

alter table profiles
  add column if not exists retention_mode text not null default 'unlimited'
    check (retention_mode in ('unlimited', 'count', 'days')),
  add column if not exists retention_count int not null default 2000,
  add column if not exists retention_days  int not null default 7;
