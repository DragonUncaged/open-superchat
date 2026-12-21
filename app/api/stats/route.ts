import { NextResponse } from "next/server";
import { getProfile } from "@/lib/db";
import { getSessionAdmin } from "@/lib/auth";
import { getStats } from "@/lib/stats";
import { isRange } from "@/lib/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/stats?range=today|week|month|all. Any dashboard member.
export async function GET(req: Request) {
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const range = new URL(req.url).searchParams.get("range") ?? "month";
  if (!isRange(range)) return NextResponse.json({ error: "Unknown range" }, { status: 400 });
  const profile = await getProfile();
  if (!profile) return NextResponse.json({ error: "No profile" }, { status: 404 });
  return NextResponse.json(
    { ...(await getStats(profile, range)), me },
    { headers: { "Cache-Control": "no-store" } }
  );
}
