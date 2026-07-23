-- 0002_admin_roles.sql — admin vs view-only roles + tightened RLS
-- Any listed member (admin or viewer) may READ dashboard data;
-- only role='admin' may WRITE.

alter table admins
  add column if not exists role text not null default 'admin'
  check (role in ('admin', 'viewer'));

drop policy if exists "admins all superchats" on superchats;
drop policy if exists "admins all profiles" on profiles;
drop policy if exists "admins all tiers" on tiers;
drop policy if exists "admins all goals" on goals;
drop policy if exists "admins read admins" on admins;

do $$
declare
  t text;
begin
  foreach t in array array['superchats', 'profiles', 'tiers', 'goals'] loop
    execute format($p$
      create policy "members read %1$s" on %1$s for select
        using ((auth.jwt() ->> 'email') in (select email from admins))
    $p$, t);
    execute format($p$
      create policy "admins write %1$s" on %1$s for all
        using ((auth.jwt() ->> 'email') in (select email from admins where role = 'admin'))
        with check ((auth.jwt() ->> 'email') in (select email from admins where role = 'admin'))
    $p$, t);
  end loop;
end $$;

create policy "members read admins" on admins for select
  using ((auth.jwt() ->> 'email') in (select email from admins));
create policy "admins write admins" on admins for all
  using ((auth.jwt() ->> 'email') in (select email from admins where role = 'admin'))
  with check ((auth.jwt() ->> 'email') in (select email from admins where role = 'admin'));
