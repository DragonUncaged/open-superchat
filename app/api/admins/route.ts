import { NextResponse } from "next/server";
import { dashboardAccess } from "@/lib/access";
import { sql } from "@/lib/db";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";
import { readJsonBody, bodyErrorResponse } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Who may open this creator's dashboard (`members`). Any member can look;
// changes need role='admin'.

// RFC 5321 compliant email validation: alphanumeric + some special chars, @ symbol, domain with TLD
const EMAIL_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
const ROLES = ["admin", "viewer"] as const;
const MAX_MEMBERS = 25;

const list = (profileId: string) => sql<{ email: string; role: string; created_at: string }[]>`
  select email, role, created_at from members where profile_id = ${profileId} order by created_at asc, email
`;

// Run one change with the creator's members locked, and undo it if it would
// leave no admin: nobody could then manage the dashboard again without SQL.
// The lock is what makes that true when two admins remove each other at once.
class Refused extends Error {}
async function change(profileId: string, fn: (tx: typeof sql) => Promise<unknown>, lastAdmin: string) {
  try {
    await sql.begin(async (tx) => {
      await tx`select 1 from profiles where id = ${profileId} for update`;
      await fn(tx as unknown as typeof sql);
      const [n] = await tx<{ admins: number; total: number }[]>`
        select count(*) filter (where role = 'admin')::int as admins, count(*)::int as total
        from members where profile_id = ${profileId}
      `;
      if (!n.admins) throw new Refused(lastAdmin);
      if (n.total > MAX_MEMBERS) throw new Refused(`A dashboard can have at most ${MAX_MEMBERS} members`);
    });
    return null;
  } catch (e) {
    if (e instanceof Refused) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}

export async function GET(req: Request) {
  const access = await dashboardAccess(req);
  if (!access.ok) return access.response;
  return NextResponse.json({ admins: await list(access.profile.id), me: access.me });
}

export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) return csrfErrorResponse();
  const access = await dashboardAccess(req, "admin");
  if (!access.ok) return access.response;
  const { me, profile } = access;

  const parsed = await readJsonBody<{ email?: unknown; role?: unknown }>(req);
  if (!parsed.ok) return bodyErrorResponse(parsed.reason);
  const email = String(parsed.body?.email ?? "").trim().toLowerCase();
  const role = ROLES.find((r) => r === parsed.body?.role) ?? "admin";
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
  }
  const refused = await change(
    profile.id,
    (tx) => tx`
      insert into members (profile_id, email, role) values (${profile.id}, ${email}, ${role})
      on conflict (profile_id, email) do update set role = excluded.role
    `,
    "You can't demote the last admin — promote someone else first"
  );
  return refused ?? NextResponse.json({ admins: await list(profile.id), me });
}

export async function DELETE(req: Request) {
  if (!validateCsrfOrigin(req)) return csrfErrorResponse();
  const access = await dashboardAccess(req, "admin");
  if (!access.ok) return access.response;
  const { me, profile } = access;

  const parsed = await readJsonBody<{ email?: unknown }>(req);
  if (!parsed.ok) return bodyErrorResponse(parsed.reason);
  const email = String(parsed.body?.email ?? "").trim().toLowerCase();
  const refused = await change(
    profile.id,
    (tx) => tx`delete from members where profile_id = ${profile.id} and email = ${email}`,
    "You can't remove the last admin — promote someone else first"
  );
  return refused ?? NextResponse.json({ admins: await list(profile.id), me });
}
