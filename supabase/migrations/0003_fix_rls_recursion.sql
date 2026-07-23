-- 0003_fix_rls_recursion.sql
-- The allowlist policies selected FROM admins inside admins' own policy →
-- infinite recursion on any PostgREST/Data-API access. Move the lookup into
-- SECURITY DEFINER functions (which don't re-trigger RLS) and rebuild every
-- policy on top of them. Fail-closed either way, but now correct.

create or replace function public.is_allowlisted()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.admins
    where email = (auth.jwt() ->> 'email')
  );
$$;

create or replace function public.is_dashboard_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.admins
    where email = (auth.jwt() ->> 'email') and role = 'admin'
  );
$$;

revoke all on function public.is_allowlisted() from public;
revoke all on function public.is_dashboard_admin() from public;
grant execute on function public.is_allowlisted() to authenticated;
grant execute on function public.is_dashboard_admin() to authenticated;

-- Drop every policy created in 0001/0002 (names differ across the two).
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('superchats','profiles','tiers','goals','admins')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Rebuild: any allowlisted member may READ; only role='admin' may WRITE.
do $$
declare t text;
begin
  foreach t in array array['superchats','profiles','tiers','goals'] loop
    execute format($p$
      create policy "members read %1$s" on public.%1$s for select
        using (public.is_allowlisted())
    $p$, t);
    execute format($p$
      create policy "admins write %1$s" on public.%1$s for all
        using (public.is_dashboard_admin())
        with check (public.is_dashboard_admin())
    $p$, t);
  end loop;
end $$;

create policy "members read admins" on public.admins for select
  using (public.is_allowlisted());
create policy "admins write admins" on public.admins for all
  using (public.is_dashboard_admin())
  with check (public.is_dashboard_admin());
