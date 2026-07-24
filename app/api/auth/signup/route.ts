import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { createSupabaseServer, supabaseConfigured } from "@/lib/supabase/server";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";
import { readJsonBody, bodyErrorResponse } from "@/lib/body";

export const runtime = "nodejs";

// First-time account setup, gated by the allowlist BEFORE any account is
// created: strangers cannot create auth users at all through the app.
export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return csrfErrorResponse();
  }
  if (!rateLimit(`signup:${clientIp(req)}`, 5, 60_000)) {
    return NextResponse.json({ error: "Too many attempts — try again in a minute" }, { status: 429 });
  }
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: "Supabase auth is not configured" }, { status: 503 });
  }

  const parsed = await readJsonBody<{ email?: unknown; password?: unknown }>(req);
  if (!parsed.ok) return bodyErrorResponse(parsed.reason);
  const body = parsed.body ?? ({} as typeof parsed.body);

  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  if (!email || password.length < 8) {
    return NextResponse.json(
      { error: "Enter your email and a password of at least 8 characters" },
      { status: 400 }
    );
  }

  let listed = await sql<{ email: string }[]>`
    select email from admins where email = ${email} limit 1
  `;

  // First-run bootstrap. The schema seeds no admin (a hard-coded one would be a
  // backdoor into every self-hosted install — see 0006_drop_seeded_admin.sql),
  // so a fresh deployment has an empty allowlist and nobody could ever sign up.
  // BOOTSTRAP_ADMIN_EMAIL claims the instance exactly once: the insert only
  // fires while `admins` is still empty, which also makes it atomic, so two
  // racing requests cannot both become admin. Once anyone is on the list the
  // variable is inert and normal allowlist rules apply.
  if (!listed.length) {
    const bootstrap = (process.env.BOOTSTRAP_ADMIN_EMAIL ?? "").trim().toLowerCase();
    if (bootstrap && bootstrap === email) {
      listed = await sql<{ email: string }[]>`
        insert into admins (email, role)
        select ${email}, 'admin'
        where not exists (select 1 from admins)
        returning email
      `;
    }
  }

  if (!listed.length) {
    return NextResponse.json(
      { error: "Access denied" },
      { status: 403 }
    );
  }

  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) {
    // Return generic error message to avoid information disclosure
    return NextResponse.json({ error: "Access denied" }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    needsConfirmation: !data.session,
  });
}
