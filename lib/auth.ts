import { sql } from "./db";
import { createSupabaseServer, supabaseConfigured } from "./supabase/server";

export type SessionAdmin = {
  email: string;
  role: "admin" | "viewer";
};

// The real dashboard guard: a valid Supabase session AND the email is on the
// admins allowlist. Auth alone is never enough (§9.2) — a stranger who somehow
// authenticates still gets null here.
export async function getSessionAdmin(): Promise<SessionAdmin | null> {
  if (!supabaseConfigured()) return null;
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const email = user?.email?.toLowerCase();
  if (!email) return null;
  const rows = await sql<{ email: string; role: "admin" | "viewer" }[]>`
    select email, role from admins where email = ${email} limit 1
  `;
  return rows[0] ?? null;
}

// Email of the signed-in user regardless of allowlist status (for the
// access-denied screen).
export async function getSessionEmail(): Promise<string | null> {
  if (!supabaseConfigured()) return null;
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.email?.toLowerCase() ?? null;
}
