import { NextResponse } from "next/server";
import { dashboardAccess } from "@/lib/access";
import { isMissingSchema } from "@/lib/db";
import { fireTestAlert, MIGRATION_HINT } from "@/lib/overlay";
import { MAX_AMOUNT } from "@/lib/tiers";
import { rateLimit } from "@/lib/ratelimit";
import { cleanText } from "@/lib/text";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";
import { readJsonBody, bodyErrorResponse } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "Fire test Super Chat" (design.md §4.5). Lands on every open overlay for
// ~30 seconds without touching `superchats`, so it never shows up in earnings,
// history or retention counts.
export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) return csrfErrorResponse();
  const access = await dashboardAccess(req, "admin");
  if (!access.ok) return access.response;
  const { me, profile } = access;
  // Keyed on the signed-in admin, not the (spoofable) client IP.
  if (!rateLimit(`test-alert:${me.email}`, 10, 60_000)) {
    return NextResponse.json({ error: "Easy — 10 test alerts a minute" }, { status: 429 });
  }

  const parsed = await readJsonBody<{ amount?: unknown; message?: unknown; name?: unknown }>(req);
  if (!parsed.ok) return bodyErrorResponse(parsed.reason);
  const body = parsed.body ?? {};

  const amount = Number.isInteger(body.amount) ? (body.amount as number) : 500;
  if (amount < 1 || amount > MAX_AMOUNT) {
    return NextResponse.json({ error: `Amount must be between ₹1 and ₹${MAX_AMOUNT}` }, { status: 400 });
  }

  try {
    const alert = await fireTestAlert(profile, {
      amount,
      message: cleanText(body.message, 400),
      name: cleanText(body.name, 60) || null,
    });
    return NextResponse.json({ ok: true, alert });
  } catch (e) {
    if (isMissingSchema(e)) return NextResponse.json({ error: MIGRATION_HINT }, { status: 503 });
    throw e;
  }
}
