import { NextResponse } from "next/server";
import { dashboardAccess } from "@/lib/access";
import { getStats } from "@/lib/stats";
import { isRange } from "@/lib/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/stats?range=today|week|month|all. Any dashboard member.
export async function GET(req: Request) {
  const access = await dashboardAccess(req);
  if (!access.ok) return access.response;
  const { me, profile } = access;
  const range = new URL(req.url).searchParams.get("range") ?? "month";
  if (!isRange(range)) return NextResponse.json({ error: "Unknown range" }, { status: 400 });
  return NextResponse.json(
    { ...(await getStats(profile, range)), me },
    { headers: { "Cache-Control": "no-store" } }
  );
}
