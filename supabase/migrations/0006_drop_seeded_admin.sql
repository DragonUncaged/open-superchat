-- 0006_drop_seeded_admin.sql — remove the hard-coded admin that 0001 used to seed.
--
-- 0001_init.sql shipped with `insert into admins (email) values
-- ('ankit.r@even.in')`. Every self-hoster who ran it granted that address
-- permanent dashboard access to their own deployment: the allowlist is what
-- /api/auth/signup, lib/auth.ts and every RLS policy key off, so the address
-- could create an account and read superchats, edit the profile and manage the
-- allowlist. That is a backdoor, not a seed. 0001 no longer inserts it.
--
-- The delete is deliberately skipped when the row is the ONLY admin: on the
-- deployment this project was developed against it IS the legitimate operator,
-- and removing the last admin would lock the dashboard with no way back in
-- short of direct SQL. Anywhere else the operator has already added their own
-- admin, so the leftover row is pure attack surface and goes away.
--
-- If your instance is locked to the seeded address and it is not yours: add
-- your own admin first (insert into admins (email, role) values
-- ('you@example.com','admin')), then re-run this migration.

delete from admins
where email = 'ankit.r@even.in'
  and exists (
    select 1 from admins other
    where other.role = 'admin' and other.email <> 'ankit.r@even.in'
  );
