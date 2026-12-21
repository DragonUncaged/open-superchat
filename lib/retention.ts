import { sql } from "./db";

export type RetentionMode = "unlimited" | "count" | "days";

// Enforce the creator's retention policy. Called opportunistically after a new
// order is created (cheap, indexed on profile_id, created_at). 'unlimited'
// skips the delete entirely.
//
// Only PAID Super Chats count toward, or are removed by, the policy. Unpaid
// rows ('created' / 'failed') are the 24h sweep's job in /api/orders. Counting
// them let abandoned checkouts (or anyone spamming /api/orders) push the
// creator's real paid history out of a "keep last N" window, and deleting them
// threw away orders that were still about to be paid: the webhook then drops
// the capture as an unknown order while the viewer's money is kept.
export async function applyRetention(profileId: string): Promise<void> {
  const [p] = await sql<
    { retention_mode: RetentionMode; retention_count: number; retention_days: number }[]
  >`
    select retention_mode, retention_count, retention_days
    from profiles where id = ${profileId} limit 1
  `;
  if (!p || p.retention_mode === "unlimited") return;

  if (p.retention_mode === "days") {
    await sql`
      delete from superchats
      where profile_id = ${profileId}
        and status not in ('created', 'failed')
        and created_at < now() - make_interval(days => ${p.retention_days})
    `;
    return;
  }

  if (p.retention_mode === "count") {
    // Keep the newest N paid rows. One statement, so the cutoff never takes a
    // round trip through a JS Date: that truncates Postgres' microseconds to
    // milliseconds, and together with `offset N` naming the (N+1)th row, the
    // old two-step version kept N+1. `id` breaks ties between equal timestamps.
    // IN (unlike NOT IN) plans as a hash semi-join.
    await sql`
      delete from superchats
      where id in (
        select id from superchats
        where profile_id = ${profileId}
          and status not in ('created', 'failed')
        order by created_at desc, id desc
        offset ${p.retention_count}
      )
    `;
  }
}
