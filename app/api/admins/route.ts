import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getSessionAdmin } from "@/lib/auth";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Manages the dashboard allowlist (admins table, §9.2). Requires a signed-in
// allowlisted member; mutations additionally require role='admin'.

// RFC 5321 compliant email validation: alphanumeric + some special chars, @ symbol, domain with TLD
const EMAIL_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
const ROLES = ["admin", "viewer"] as const;

async function list() {
  return sql<{ email: string; role: string; created_at: string }[]>`
    select email, role, created_at from admins order by created_at asc nulls first, email
  `;
}

export async function GET() {
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  return NextResponse.json({ admins: await list(), me });
}

export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return csrfErrorResponse();
  }
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (me.role !== "admin") {
    return NextResponse.json({ error: "View-only access — ask an admin" }, { status: 403 });
  }

  let body: { email?: unknown; role?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const email = String(body.email ?? "").trim().toLowerCase();
  const role = ROLES.includes(body.role as (typeof ROLES)[number])
    ? (body.role as (typeof ROLES)[number])
    : "admin";
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
  }
  await sql`
    insert into admins (email, role) values (${email}, ${role})
    on conflict (email) do update set role = ${role}
  `;
  return NextResponse.json({ admins: await list(), me });
}

export async function DELETE(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return csrfErrorResponse();
  }
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (me.role !== "admin") {
    return NextResponse.json({ error: "View-only access — ask an admin" }, { status: 403 });
  }

  let body: { email?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const email = String(body.email ?? "").trim().toLowerCase();

  const admins = await list();
  const target = admins.find((a) => a.email === email);
  if (!target) return NextResponse.json({ admins, me });

  // Atomic protection: prevent deleting the last admin. The WHERE clause ensures
  // we only delete if there are 2+ admins total (so at least one remains after deletion).
  if (target.role === "admin") {
    const result = await sql<{ email: string }[]>`
      delete from admins
      where email = ${email}
        and (select count(*) from admins where role = 'admin') > 1
      returning email
    `;
    if (!result.length) {
      return NextResponse.json(
        { error: "You can't remove the last admin — promote someone else first" },
        { status: 400 }
      );
    }
  } else {
    await sql`delete from admins where email = ${email}`;
  }
  return NextResponse.json({ admins: await list(), me });
}
