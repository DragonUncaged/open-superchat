import { NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";

// Magic-link / OAuth landing: exchange the code for a session cookie.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  let next = url.searchParams.get("next") ?? "/dashboard/settings";

  // Validate next is a relative URL on the same origin to prevent open redirects
  if (!next.startsWith("/")) {
    next = "/dashboard/settings";
  }
  try {
    const nextUrl = new URL(next, url.origin);
    if (nextUrl.origin !== url.origin) {
      next = "/dashboard/settings";
    }
  } catch {
    next = "/dashboard/settings";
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
