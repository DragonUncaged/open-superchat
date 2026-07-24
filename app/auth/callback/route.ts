import { NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { safeNextPath, DEFAULT_NEXT } from "@/lib/nav";

// Magic-link / OAuth landing: exchange the code for a session cookie.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");

  // Same rule the login form applies, plus a belt-and-braces origin check on
  // the resolved URL.
  let next = safeNextPath(url.searchParams.get("next"));
  try {
    if (new URL(next, url.origin).origin !== url.origin) next = DEFAULT_NEXT;
  } catch {
    next = DEFAULT_NEXT;
  }

  if (code) {
    const supabase = await createSupabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(next, url.origin));
    }
  }
  return NextResponse.redirect(new URL("/login?error=auth_callback", url.origin));
}
