import { NextResponse } from "next/server";
import { sql, getProfile } from "@/lib/db";
import { getSessionAdmin } from "@/lib/auth";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const profile = await getProfile();
  if (!profile) return NextResponse.json({ error: "No profile" }, { status: 404 });
  return NextResponse.json({ profile });
}

export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return csrfErrorResponse();
  }
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (me.role !== "admin") {
    return NextResponse.json({ error: "View-only access — ask an admin" }, { status: 403 });
  }
  let body: {
    display_name?: unknown;
    tagline?: unknown;
    is_live?: unknown;
    preset_amounts?: unknown;
    min_amount?: unknown;
    retention_mode?: unknown;
    retention_count?: unknown;
    retention_days?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const profile = await getProfile();
  if (!profile) return NextResponse.json({ error: "No profile" }, { status: 404 });

  const displayName =
    typeof body.display_name === "string" && body.display_name.trim()
      ? body.display_name.trim().slice(0, 60)
      : profile.display_name;
  const tagline =
    typeof body.tagline === "string" ? body.tagline.trim().slice(0, 160) : profile.tagline;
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

  const [updated] = await sql`
    update profiles
    set display_name = ${displayName},
        tagline = ${tagline},
        is_live = ${isLive ?? false},
        preset_amounts = ${presets},
        min_amount = ${minAmount},
        retention_mode = ${retentionMode},
        retention_count = ${retentionCount},
        retention_days = ${retentionDays}
    where id = ${profile.id}
    returning *
  `;
  return NextResponse.json({ profile: updated });
}
