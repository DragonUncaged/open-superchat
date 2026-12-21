import { sql, getProfile, type ProfileRow } from "./db";
import { platformMode } from "./mode";
import { handleProblem, normalizeHandle } from "./handle";

// Who a public request (tip page, new order) is for.
//
// The oldest profile is the "home" creator: the one a self-hosted install is
// about, the one `admins` manages, and the only one whose money may go through
// the Razorpay keys in the environment.
export type Creator = { profile: ProfileRow; home: boolean };

export async function homeCreator(): Promise<Creator | null> {
  const profile = await getProfile();
  return profile ? { profile, home: true } : null;
}

export async function creatorByHandle(raw: unknown): Promise<Creator | null> {
  const handle = normalizeHandle(raw);
  if (handleProblem(handle)) return null; // junk paths never reach the database
  const [row] = await sql<(ProfileRow & { is_home: boolean })[]>`
    select p.*, p.id = (select id from profiles order by created_at asc, id asc limit 1) as is_home
    from profiles p where p.handle = ${handle} limit 1
  `;
  if (!row) return null;
  const { is_home, ...profile } = row;
  return { profile, home: is_home };
}

// Self-hosted: always the one creator, whatever the client sent. Platform: the
// named creator, and never a stand-in when the name is unknown: the viewer
// would be paying someone they didn't pick. No name at all means the home page.
export async function creatorForOrder(handle: unknown): Promise<Creator | null> {
  if (!platformMode() || handle === undefined || handle === null) return homeCreator();
  return creatorByHandle(handle);
}

// The Razorpay keys in the environment belong to the home creator. Until
// creators can connect their own account, an order for anyone else would pay
// the wrong person, so it is refused here rather than only hidden in the UI.
export function acceptsPayments(creator: Creator): boolean {
  return creator.home;
}
