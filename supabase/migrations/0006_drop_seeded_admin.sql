-- 0006_drop_seeded_admin.sql — remove the hard-coded admin that 0001 used to seed.
--
-- 0001_init.sql shipped with an `insert into admins` naming the original
-- author's email. Every self-hoster who ran it granted that address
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

-- The address is matched by its md5 so that it isn't published here in the clear.
delete from admins
where md5(email) = '48c136d63d040eb9127afdb41ca88836'
  and exists (
    select 1 from admins other
    where other.role = 'admin' and md5(other.email) <> '48c136d63d040eb9127afdb41ca88836'
  );
