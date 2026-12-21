import { NextResponse } from "next/server";
import { sql, getProfile } from "@/lib/db";
import { getSessionAdmin } from "@/lib/auth";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";
import { readJsonBody, bodyErrorResponse } from "@/lib/body";
import { MODERATION_FROM, isModerationAction, type FeedRow } from "@/lib/alert";
import { isMissingSchema, MIGRATION_HINT } from "@/lib/overlay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RETURNING = sql`
  returning id, sender_name, is_anonymous, message, amount, currency, tier_name, tier_color,
            status, created_at, paid_at, shown_at, dismissed_at, razorpay_payment_id
`;

// approve / hide / replay / skip (design.md §4.4).
//
//   approve  held ('paid')              → 'approved': joins the overlay queue
//   skip     queued or on screen        → 'shown' + dismissed_at: never shown /
//                                          taken off screen, kept in history and
//                                          earnings (it was paid for)
//   hide     held, queued or shown      → 'hidden': moderated away, off screen
//   replay   shown or hidden            → 'approved', shown_at cleared: plays again
//
// The allowed starting statuses come from lib/alert.ts (the feed offers buttons
// from the same table) and are checked inside the UPDATE itself, so two admins
// acting on the same row at once can't both win, and a refunded row can never
// be pushed back on stream.
export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) return csrfErrorResponse();
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (me.role !== "admin") {
    return NextResponse.json({ error: "View-only access — ask an admin" }, { status: 403 });
  }

  const parsed = await readJsonBody<{ id?: unknown; action?: unknown }>(req);
  if (!parsed.ok) return bodyErrorResponse(parsed.reason);
  const { id, action } = parsed.body ?? {};
  if (typeof id !== "string" || !UUID.test(id)) {
    return NextResponse.json({ error: "Unknown Super Chat" }, { status: 400 });
  }
  if (!isModerationAction(action)) {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  const profile = await getProfile();
  if (!profile) return NextResponse.json({ error: "No profile" }, { status: 404 });
  const from = MODERATION_FROM[action];

  try {
    let rows: FeedRow[];
    switch (action) {
      case "approve":
        rows = await sql<FeedRow[]>`
          update superchats set status = 'approved', dismissed_at = null
          where id = ${id} and profile_id = ${profile.id} and status in ${sql(from)}
          ${RETURNING}
        `;
        break;
      case "skip":
        rows = await sql<FeedRow[]>`
          update superchats set status = 'shown', dismissed_at = coalesce(dismissed_at, now())
          where id = ${id} and profile_id = ${profile.id} and status in ${sql(from)}
          ${RETURNING}
        `;
        break;
      case "hide":
        rows = await sql<FeedRow[]>`
          update superchats set status = 'hidden', dismissed_at = coalesce(dismissed_at, now())
          where id = ${id} and profile_id = ${profile.id} and status in ${sql(from)}
          ${RETURNING}
        `;
        break;
      case "replay":
        rows = await sql<FeedRow[]>`
          update superchats set status = 'approved', shown_at = null, dismissed_at = null
          where id = ${id} and profile_id = ${profile.id} and status in ${sql(from)}
          ${RETURNING}
        `;
        break;
    }
    if (!rows.length) {
      return NextResponse.json(
        { error: "That Super Chat changed in the meantime — refresh and try again" },
        { status: 409 }
      );
    }
    return NextResponse.json({ ok: true, item: rows[0] });
  } catch (e) {
    if (isMissingSchema(e)) return NextResponse.json({ error: MIGRATION_HINT }, { status: 503 });
    throw e;
  }
}
