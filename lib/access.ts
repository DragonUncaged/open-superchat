import { NextResponse } from "next/server";
import { getSessionUser, membershipsOf, type Membership, type Role } from "./auth";
import { isMissingSchema, type ProfileRow } from "./db";

export const MEMBERS_HINT =
  "The database is missing the creators migration — apply supabase/migrations/0008_creators.sql";

export type Access = { me: { email: string; role: Role }; profile: ProfileRow; home: boolean };
type Result = ({ ok: true } & Access) | { ok: false; response: NextResponse };

const refuse = (status: number, error: string): Result => ({
  ok: false,
  response: NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } }),
});

// The one gate for every dashboard API: who is asking, for which creator, and
// may they. `profile` is the only creator the caller may touch; every query must
// filter on profile.id.
//
// The page says which dashboard it is showing (X-Creator-Id, or ?creator= for
// plain links), because a cookie would let switching in one tab make a save in
// another land on the wrong creator. It only picks among the memberships.
export async function dashboardAccess(req: Request, need: Role = "viewer"): Promise<Result> {
  const user = await getSessionUser();
  if (!user) return refuse(401, "Not signed in");
  let list: Membership[];
  try {
    list = await membershipsOf(user);
  } catch (e) {
    if (isMissingSchema(e)) return refuse(503, MEMBERS_HINT);
    throw e;
  }
  const wanted = req.headers.get("x-creator-id") ?? new URL(req.url).searchParams.get("creator");
  const m = wanted ? list.find((x) => x.profile.id === wanted) : list[0];
  if (!m) return refuse(403, "You don't have access to this dashboard");
  if (need === "admin" && m.role !== "admin") return refuse(403, "View-only access — ask an admin");
  return { ok: true, me: { email: user.email, role: m.role }, profile: m.profile, home: m.home };
}
