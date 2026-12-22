import { NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { publicOrigin, safeNextPath, DEFAULT_NEXT } from "@/lib/nav";

// Magic-link / OAuth landing: exchange the code for a session cookie.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = publicOrigin(req, process.env.TRUST_PROXY !== "false");
  const code = url.searchParams.get("code");

  // Same rule the login form applies, plus a belt-and-braces origin check on
  // the resolved URL.
  let next = safeNextPath(url.searchParams.get("next"));
  try {
    if (new URL(next, origin).origin !== origin) next = DEFAULT_NEXT;
  } catch {
    next = DEFAULT_NEXT;
  }

  if (code) {
    const supabase = await createSupabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(next, origin));
    }
  }
  return NextResponse.redirect(new URL("/login?error=auth_callback", origin));
}
