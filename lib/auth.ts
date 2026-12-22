import { sql, type ProfileRow } from "./db";
import { platformMode } from "./mode";
import { createSupabaseServer, supabaseConfigured } from "./supabase/server";

// Who is signed in, and whose dashboards they may open.
//
// Signing in proves nothing but an email address (§9.2). Access comes only from
// a `members` row for that address, looked up on every request.

export type Role = "admin" | "viewer";
export type SessionUser = { id: string; email: string };
export type Membership = { role: Role; home: boolean; profile: ProfileRow };

export async function getSessionUser(): Promise<SessionUser | null> {
  if (!supabaseConfigured()) return null;
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const email = user?.email?.toLowerCase();
  // Membership is by email, so an address nobody has proved is theirs is no
  // address at all. (Anonymous sign-ins have none.)
  if (!user || !email || !user.email_confirmed_at) return null;
  return { id: user.id, email };
}

// Their own page first, then the ones they were added to, oldest first: being
// added to a stranger's dashboard must not change what you land on.
export async function membershipsOf(user: SessionUser): Promise<Membership[]> {
  const rows = await sql<(ProfileRow & { member_role: Role; is_home: boolean })[]>`
    select p.*, m.role as member_role,
           p.id = (select id from profiles order by created_at asc, id asc limit 1) as is_home
    from members m join profiles p on p.id = m.profile_id
    where m.email = ${user.email}
    order by (p.user_id is not distinct from ${user.id}::uuid) desc, m.created_at asc, p.id asc
  `;
  return rows
    .map(({ member_role, is_home, ...profile }) => ({ role: member_role, home: is_home, profile }))
    .filter((m) => m.home || platformMode()); // self-hosted: there is only the one creator
}
