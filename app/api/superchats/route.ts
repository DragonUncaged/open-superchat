import { NextResponse } from "next/server";
import { sql, getProfile } from "@/lib/db";
import { getSessionAdmin } from "@/lib/auth";
import { isMissingSchema, MIGRATION_HINT } from "@/lib/overlay";
import type { FeedRow } from "@/lib/alert";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLUMNS = sql`
  id, sender_name, is_anonymous, message, amount, currency, tier_name, tier_color, status,
  created_at, paid_at, shown_at, dismissed_at, razorpay_payment_id
`;

// Live feed for the dashboard (design.md §4.4). Paid rows only: unpaid
// 'created' / 'failed' rows are checkout noise, not Super Chats. Held rows are
// returned separately and in full, so an old held message can't fall off the
// end of "latest 100" and sit unreviewed forever.
export async function GET() {
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const profile = await getProfile();
  if (!profile) return NextResponse.json({ error: "No profile" }, { status: 404 });

  try {
    const [items, held, [{ queued }]] = await Promise.all([
      sql<FeedRow[]>`
        select ${COLUMNS} from superchats
        where profile_id = ${profile.id} and status not in ('created', 'failed')
        order by coalesce(paid_at, created_at) desc, id desc
        limit 100
      `,
      sql<FeedRow[]>`
        select ${COLUMNS} from superchats
        where profile_id = ${profile.id} and status = 'paid'
        order by coalesce(paid_at, created_at) asc, id asc
        limit 200
      `,
      sql<{ queued: number }[]>`
        select count(*)::int as queued from superchats
        where profile_id = ${profile.id} and status = 'approved'
      `,
    ]);
    return NextResponse.json(
      {
        items,
        held,
        queued,
        moderation: {
          mode: profile.moderation_mode,
          holdBelow: profile.hold_below_amount,
        },
        me,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    if (isMissingSchema(e)) return NextResponse.json({ error: MIGRATION_HINT }, { status: 503 });
    throw e;
  }
}
