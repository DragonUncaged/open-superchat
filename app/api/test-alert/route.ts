import { NextResponse } from "next/server";
import { getSessionAdmin } from "@/lib/auth";
import { fireTestAlert, isMissingSchema, MIGRATION_HINT } from "@/lib/overlay";
import { MAX_AMOUNT } from "@/lib/tiers";
import { rateLimit } from "@/lib/ratelimit";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";
import { readJsonBody, bodyErrorResponse } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sanitize(s: unknown, max: number): string {
  if (typeof s !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\x00-\x08\x0B-\x1F\x7F]/g, "").trim().slice(0, max);
}

// "Fire test Super Chat" (design.md §4.5). Lands on every open overlay for
// ~30 seconds without touching `superchats`, so it never shows up in earnings,
// history or retention counts.
export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) return csrfErrorResponse();
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (me.role !== "admin") {
    return NextResponse.json({ error: "View-only access — ask an admin" }, { status: 403 });
  }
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
    const alert = await fireTestAlert({
      amount,
      message: sanitize(body.message, 400),
      name: sanitize(body.name, 60) || null,
    });
    if (!alert) return NextResponse.json({ error: "No creator profile configured" }, { status: 503 });
    return NextResponse.json({ ok: true, alert });
  } catch (e) {
    if (isMissingSchema(e)) return NextResponse.json({ error: MIGRATION_HINT }, { status: 503 });
    throw e;
  }
}
