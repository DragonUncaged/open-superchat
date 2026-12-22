import crypto from "crypto";
import type { TransactionSql } from "postgres";
import type { SessionUser } from "./auth";
import { sql, getProfile, isMissingSchema, type ProfileRow } from "./db";
import { platformMode } from "./mode";
import { handleProblem, normalizeHandle } from "./handle";
import { DEFAULT_TIERS } from "./tiers";

// Who a public request (tip page, new order) is for.
//
// The oldest profile is the "home" creator: the one a self-hosted install is
// about, and the only one whose money may go through
// the Razorpay keys in the environment.
export type Creator = { profile: ProfileRow; home: boolean };

export async function homeCreator(): Promise<Creator | null> {
  const profile = await getProfile();
  return profile ? { profile, home: true } : null;
}

// By username, or by one they used before: `profile.handle` is then the new one,
// and pages redirect to it.
export async function creatorByHandle(raw: unknown): Promise<Creator | null> {
  const handle = normalizeHandle(raw);
  if (handleProblem(handle)) return null; // junk paths never reach the database
  const find = (owner: ReturnType<typeof sql>) => sql<(ProfileRow & { is_home: boolean })[]>`
    select p.*, p.id = (select id from profiles order by created_at asc, id asc limit 1) as is_home
    from profiles p where ${owner} limit 1
  `;
  let [row] = await find(sql`p.handle = ${handle}`);
  if (!row) {
    try {
      [row] = await find(sql`p.id = (select profile_id from old_handles where handle = ${handle})`);
    } catch (e) {
      if (!isMissingSchema(e)) throw e; // before 0008 there are none
    }
  }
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

// ── Usernames and new creators ──────────────────────────────────────────────

const OLD_HANDLES_KEPT = 3; // beyond that, renaming would be a way to hoard names

// Username changes take turns, so "is it free?" and "take it" can't interleave
// with someone else's. They are rare enough for one lock.
const lockHandles = (tx: TransactionSql) => tx`select pg_advisory_xact_lock(7300801)`;

async function handleTaken(tx: TransactionSql, handle: string, by: string | null): Promise<boolean> {
  const rows = await tx`
    select 1 from profiles where handle = ${handle} and id is distinct from ${by}::uuid
    union all
    select 1 from old_handles where handle = ${handle} and profile_id is distinct from ${by}::uuid
  `;
  return rows.length > 0;
}

// Make `wanted` (already validated) this creator's username; the old one keeps
// leading to them. False if it is, or was, someone else's.
export async function changeHandle(
  tx: TransactionSql,
  profile: Pick<ProfileRow, "id">,
  wanted: string
): Promise<boolean> {
  await lockHandles(tx);
  if (await handleTaken(tx, wanted, profile.id)) return false;
  await tx`delete from old_handles where handle = ${wanted}`; // taking back their own
  await tx`
    insert into old_handles (handle, profile_id)
    select handle, id from profiles where id = ${profile.id} and handle is not null and handle <> ${wanted}
    on conflict (handle) do nothing
  `;
  await tx`
    delete from old_handles where profile_id = ${profile.id} and handle not in (
      select handle from old_handles where profile_id = ${profile.id}
      order by released_at desc, handle limit ${OLD_HANDLES_KEPT}
    )
  `;
  await tx`update profiles set handle = ${wanted} where id = ${profile.id}`;
  return true;
}

export type NewCreator =
  | { ok: true; id: string; handle: string }
  | { ok: false; reason: "taken" | "has_page" };

// A page for a signed-in account: profile, tier ladder and the owner's
// membership, or nothing. One per account.
export async function createCreator(
  user: SessionUser,
  input: { handle: string; displayName: string }
): Promise<NewCreator> {
  return sql.begin(async (tx): Promise<NewCreator> => {
    await lockHandles(tx);
    const [own] = await tx`select 1 from profiles where user_id = ${user.id}`;
    if (own) return { ok: false, reason: "has_page" };
    if (await handleTaken(tx, input.handle, null)) return { ok: false, reason: "taken" };
    const [{ id }] = await tx<{ id: string }[]>`
      insert into profiles (user_id, handle, display_name)
      values (${user.id}, ${input.handle}, ${input.displayName})
      returning id
    `;
    await tx`insert into tiers ${tx(DEFAULT_TIERS.map((t) => ({ ...t, profile_id: id })))}`;
    await tx`insert into members (profile_id, email, role) values (${id}, ${user.email}, 'admin')`;
    return { ok: true, id, handle: input.handle };
  });
}

export async function ownsPage(user: SessionUser): Promise<boolean> {
  return (await sql`select 1 from profiles where user_id = ${user.id}`).length > 0;
}

// ── Overlay link ────────────────────────────────────────────────────────────

// `openssl rand -hex 24` is 48 chars. Anything short is ignored outright: this
// token is the only thing between the internet and the creator's message feed.
const MIN_TOKEN_LENGTH = 24;

// OVERLAY_TOKEN belongs to the home creator, and wins over a generated one so
// that the links already in their OBS keep working.
export function envOverlayToken(): string | null {
  const t = (process.env.OVERLAY_TOKEN ?? "").trim();
  return t.length >= MIN_TOKEN_LENGTH ? t : null;
}

export async function overlayTokenFor(c: Creator): Promise<{ token: string; resettable: boolean }> {
  const env = c.home ? envOverlayToken() : null;
  if (env) return { token: env, resettable: false };
  const [row] = await sql<{ overlay_token: string }[]>`
    insert into creator_secrets (profile_id, overlay_token)
    values (${c.profile.id}, ${crypto.randomBytes(24).toString("hex")})
    on conflict (profile_id) do update
      set overlay_token = coalesce(creator_secrets.overlay_token, excluded.overlay_token)
    returning overlay_token
  `;
  return { token: row.overlay_token, resettable: true };
}

export async function resetOverlayToken(c: Creator): Promise<void> {
  await sql`
    insert into creator_secrets (profile_id, overlay_token)
    values (${c.profile.id}, ${crypto.randomBytes(24).toString("hex")})
    on conflict (profile_id) do update set overlay_token = excluded.overlay_token
  `;
}
