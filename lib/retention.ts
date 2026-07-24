import { sql } from "./db";

export type RetentionMode = "unlimited" | "count" | "days";

// Enforce the creator's retention policy. Called opportunistically after a new
// order is created (cheap, indexed on profile_id, created_at). 'unlimited'
// skips the delete entirely.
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
        and created_at < now() - make_interval(days => ${p.retention_days})
    `;
    return;
  }

  if (p.retention_mode === "count") {
    // Keep the newest N rows; delete everything older beyond that window.
    // Uses ORDER BY LIMIT OFFSET instead of NOT IN for better performance on large datasets
    // to avoid timeouts that can occur with subquery-based deletion.
    const cutoff = await sql<{ created_at: string | null }[]>`
      select created_at from superchats
      where profile_id = ${profileId}
      order by created_at desc
      limit 1 offset ${p.retention_count}
    `;
    if (cutoff.length && cutoff[0].created_at) {
      await sql`
        delete from superchats
        where profile_id = ${profileId}
          and created_at < ${cutoff[0].created_at}
      `;
    }
  }
}
