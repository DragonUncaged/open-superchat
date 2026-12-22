import { NextResponse } from "next/server";
import { sql, type ProfileRow } from "@/lib/db";
import { changeHandle } from "@/lib/creators";
import { dashboardAccess } from "@/lib/access";
import { razorpayConfigured } from "@/lib/razorpay";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";
import { readJsonBody, bodyErrorResponse } from "@/lib/body";
import { handleProblem, normalizeHandle } from "@/lib/handle";
import { platformMode } from "@/lib/mode";
import { cleanText } from "@/lib/text";

// The account id is nobody's business but the server's.
const forDashboard = ({ user_id: _, ...profile }: ProfileRow) => profile;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Setup status for the Settings → Connections card. Members only: the public
// /api/health deliberately returns nothing but { ok }. Booleans, plus the
// Razorpay *publishable* key id, which every tip-page visitor already receives
// from /api/orders. No secret leaves the server. The environment's keys are the
// home creator's, so nobody else is told about them.
function connections() {
  const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || null;
  return {
    db: true, // this handler just read the profile
    razorpay: razorpayConfigured(),
    razorpayKeyId: keyId,
    razorpayMode: keyId?.startsWith("rzp_live_")
      ? ("live" as const)
      : keyId?.startsWith("rzp_test_")
        ? ("test" as const)
        : null,
    webhookSecret: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
  };
}

export async function GET(req: Request) {
  const access = await dashboardAccess(req);
  if (!access.ok) return access.response;
  const { profile, home } = access;
  return NextResponse.json({
    profile: forDashboard(profile),
    connections: home ? connections() : null,
    platform: platformMode(),
  });
}

export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return csrfErrorResponse();
  }
  const access = await dashboardAccess(req, "admin");
  if (!access.ok) return access.response;
  const { profile } = access;
  const parsed = await readJsonBody<{
    display_name?: unknown;
    handle?: unknown;
    tagline?: unknown;
    is_live?: unknown;
    preset_amounts?: unknown;
    min_amount?: unknown;
    moderation_mode?: unknown;
    hold_below_amount?: unknown;
    retention_mode?: unknown;
    retention_count?: unknown;
    retention_days?: unknown;
  }>(req);
  if (!parsed.ok) return bodyErrorResponse(parsed.reason);
  const body = parsed.body ?? ({} as typeof parsed.body);


  const displayName =
    typeof body.display_name === "string" && body.display_name.trim()
      ? cleanText(body.display_name, 60)
      : profile.display_name;

  // Only checked when it changes, so a username from before these rules can't
  // block saving the rest of the form.
  let newHandle: string | null = null;
  if (platformMode() && typeof body.handle === "string") {
    const wanted = normalizeHandle(body.handle);
    if (wanted !== profile.handle) {
      const problem = handleProblem(wanted);
      if (problem) return NextResponse.json({ error: problem }, { status: 400 });
      newHandle = wanted;
    }
  }
  const tagline =
    typeof body.tagline === "string" ? cleanText(body.tagline, 160) : profile.tagline;
  const isLive = typeof body.is_live === "boolean" ? body.is_live : profile.is_live;

  let presets = profile.preset_amounts;
  if (
    Array.isArray(body.preset_amounts) &&
    body.preset_amounts.length >= 1 &&
    body.preset_amounts.length <= 8 &&
    body.preset_amounts.every((n) => Number.isInteger(n) && n >= 1 && n <= 500000)
  ) {
    presets = body.preset_amounts as number[];
  }

  const minAmount =
    Number.isInteger(body.min_amount) &&
    (body.min_amount as number) >= 1 &&
    (body.min_amount as number) <= 500000
      ? (body.min_amount as number)
      : profile.min_amount;

  const moderationMode = ["auto", "approve", "hold_below"].includes(body.moderation_mode as string)
    ? (body.moderation_mode as string)
    : profile.moderation_mode;

  // When switching to hold_below mode, require a valid threshold; can't use 0
  // (default) as that would auto-approve all payments, defeating the purpose.
  let holdBelowAmount = profile.hold_below_amount;
  if (moderationMode === "hold_below") {
    if (
      Number.isInteger(body.hold_below_amount) &&
      (body.hold_below_amount as number) >= 1 &&
      (body.hold_below_amount as number) <= 500000
    ) {
      holdBelowAmount = body.hold_below_amount as number;
    } else if (
      typeof body.hold_below_amount !== "undefined" &&
      moderationMode === "hold_below"
    ) {
      // User tried to set hold_below mode but provided invalid threshold
      return NextResponse.json(
        { error: "hold_below mode requires an amount between ₹1 and ₹500000" },
        { status: 400 }
      );
    }
    // If no threshold provided but mode is hold_below, keep existing or reject if unset
    if (!holdBelowAmount) {
      return NextResponse.json(
        { error: "hold_below mode requires an amount between ₹1 and ₹500000" },
        { status: 400 }
      );
    }
  } else if (
    Number.isInteger(body.hold_below_amount) &&
    (body.hold_below_amount as number) >= 1 &&
    (body.hold_below_amount as number) <= 500000
  ) {
    // Allow updating the threshold even if not in hold_below mode yet
    holdBelowAmount = body.hold_below_amount as number;
  }

  const retentionMode = ["unlimited", "count", "days"].includes(body.retention_mode as string)
    ? (body.retention_mode as string)
    : profile.retention_mode;
  const retentionCount =
    Number.isInteger(body.retention_count) &&
    (body.retention_count as number) >= 10 &&
    (body.retention_count as number) <= 1_000_000
      ? (body.retention_count as number)
      : profile.retention_count;
  const retentionDays =
    Number.isInteger(body.retention_days) &&
    (body.retention_days as number) >= 1 &&
    (body.retention_days as number) <= 3650
      ? (body.retention_days as number)
      : profile.retention_days;

  const updated = await sql.begin(async (tx) => {
    if (newHandle && !(await changeHandle(tx, profile, newHandle))) return null;
    const [row] = await tx<ProfileRow[]>`
      update profiles
      set display_name = ${displayName},
          tagline = ${tagline},
          is_live = ${isLive ?? false},
          preset_amounts = ${presets},
          min_amount = ${minAmount},
          moderation_mode = ${moderationMode},
          hold_below_amount = ${holdBelowAmount},
          retention_mode = ${retentionMode},
          retention_count = ${retentionCount},
          retention_days = ${retentionDays}
      where id = ${profile.id}
      returning *
    `;
    return row;
  });
  if (!updated) return NextResponse.json({ error: "That username is taken" }, { status: 409 });
  return NextResponse.json({ profile: forDashboard(updated) });
}
