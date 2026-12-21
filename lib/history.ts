import { sql } from "./db";
import {
  REPORT_TZ, formatCursor, isHistoryStatus, isRange, likePattern,
  type Cursor, type HistoryStatus, type Range,
} from "./report";

export type HistoryRow = {
  id: string;
  at: string; // UTC, microseconds
  local_at: string; // creator's wall clock, for the CSV
  sender_name: string | null;
  is_anonymous: boolean | null;
  message: string;
  amount: number;
  currency: string;
  tier_name: string | null;
  tier_color: string | null;
  status: HistoryStatus;
  razorpay_fee: number | null;
  razorpay_payment_id: string | null;
};
export type HistoryFilter = { status: HistoryStatus | null; range: Range; q: string };

export function parseFilter(p: URLSearchParams): HistoryFilter {
  const status = p.get("status");
  const range = p.get("range");
  return {
    status: isHistoryStatus(status) ? status : null,
    range: isRange(range) ? range : "all",
    q: (p.get("q") ?? "").trim().slice(0, 100),
  };
}

// Newest first, keyset-paged so rows arriving meanwhile can't shift the pages.
// `::text::timestamptz` on the cursor is deliberate: see the note in stats.ts.
export async function historyPage(
  profileId: string,
  f: HistoryFilter,
  cursor: Cursor | null,
  limit: number
): Promise<{ rows: HistoryRow[]; next: string | null }> {
  const at = sql`coalesce(paid_at, created_at)`;
  const unit = f.range === "today" ? "day" : f.range;
  const like = likePattern(f.q);
  const rows = await sql<HistoryRow[]>`
    select id, sender_name, is_anonymous, message, amount, currency, tier_name, tier_color,
           status, razorpay_fee, razorpay_payment_id,
           to_char(${at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
           to_char(${at} at time zone ${REPORT_TZ}, 'YYYY-MM-DD HH24:MI:SS') as local_at
    from superchats
    where profile_id = ${profileId}
      and ${f.status ? sql`status = ${f.status}` : sql`status not in ('created', 'failed')`}
      ${f.range === "all" ? sql`` : sql`and ${at} >= date_trunc(${unit}, now() at time zone ${REPORT_TZ}) at time zone ${REPORT_TZ}`}
      ${f.q ? sql`and (sender_name ilike ${like} or message ilike ${like} or razorpay_payment_id ilike ${like})` : sql``}
      ${cursor ? sql`and (${at}, id) < (${cursor.at}::text::timestamptz, ${cursor.id}::uuid)` : sql``}
    order by ${at} desc, id desc
    limit ${limit + 1}
  `;
  const page = rows.slice(0, limit);
  const tail = page[page.length - 1];
  return { rows: page, next: rows.length > limit && tail ? formatCursor(tail) : null };
}
