import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { createSupabaseServer, supabaseConfigured } from "@/lib/supabase/server";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";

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

  let body: { email?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  if (!email || password.length < 8) {
    return NextResponse.json(
      { error: "Enter your email and a password of at least 8 characters" },
      { status: 400 }
    );
  }

  const listed = await sql<{ email: string }[]>`
    select email from admins where email = ${email} limit 1
  `;
  if (!listed.length) {
    return NextResponse.json(
      { error: "Access denied" },
      { status: 403 }
    );
  }

  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) {
    const msg = /already registered/i.test(error.message)
      ? "Access denied"
      : error.message;
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    needsConfirmation: !data.session,
  });
}
