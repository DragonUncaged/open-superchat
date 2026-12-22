import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { platformMode, signupOpen } from "@/lib/mode";
import { createSupabaseServer, supabaseConfigured } from "@/lib/supabase/server";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";
import { readJsonBody, bodyErrorResponse } from "@/lib/body";

export const runtime = "nodejs";

const HOME = sql`(select id from profiles order by created_at asc, id asc limit 1)`;

// First-time account setup. Unless sign-up is open (lib/mode.ts), only emails
// already on a dashboard's member list get an account through the app. Either way
// an account opens nothing by itself: see lib/auth.ts.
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
    select m.email from members m
    where m.email = ${email} and (${platformMode()} or m.profile_id = ${HOME}) limit 1
  `;

  // First-run bootstrap. The schema seeds no admin (a hard-coded one would be a
  // backdoor into every self-hosted install — see 0006_drop_seeded_admin.sql),
  // so a fresh deployment's first creator has no members and nobody could sign in.
  // BOOTSTRAP_ADMIN_EMAIL claims that creator exactly once: the insert only
  // fires while they have no member at all, whoever else has made a page since.
  // Afterwards the variable is inert and normal rules apply.
  if (!listed.length) {
    const bootstrap = (process.env.BOOTSTRAP_ADMIN_EMAIL ?? "").trim().toLowerCase();
    if (bootstrap && bootstrap === email) {
      listed = await sql<{ email: string }[]>`
        insert into members (profile_id, email, role)
        select home.id, ${email}, 'admin' from (select ${HOME} as id) home
        where home.id is not null and not exists (select 1 from members where profile_id = home.id)
        on conflict do nothing
        returning email
      `;
    }
  }

  if (!listed.length && !signupOpen()) {
    return NextResponse.json(
      { error: "Access denied" },
      { status: 403 }
    );
  }

  const supabase = await createSupabaseServer();
  // The confirmation link must come back here, not to the Supabase project's
  // default site. The origin was just checked against this request's own host.
  const origin = new URL(req.headers.get("origin") ?? req.headers.get("referer")!).origin;
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/auth/callback?next=/dashboard` },
  });
  if (error) {
    // The code says why (weak password, email limits, SMTP not set up); the
    // visitor only gets what they can act on.
    console.error(`signup failed: ${error.code ?? error.name} (${error.status})`);
    const [status, message] =
      error.code === "weak_password"
        ? [400, "That password is too easy to guess — pick a longer one"]
        : error.code === "over_email_send_rate_limit" || error.status === 429
          ? [429, "Too many sign-ups right now — try again in an hour"]
          : [400, "Could not create the account"];
    return NextResponse.json({ error: message }, { status: status as number });
  }

  return NextResponse.json({
    ok: true,
    needsConfirmation: !data.session,
  });
}
