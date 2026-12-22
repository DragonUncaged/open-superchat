import { NextResponse } from "next/server";
import { dashboardAccess } from "@/lib/access";
import { historyPage, parseFilter } from "@/lib/history";
import { parseCursor } from "@/lib/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/history?status=&range=&q=&cursor=. Any dashboard member.
export async function GET(req: Request) {
  const access = await dashboardAccess(req);
  if (!access.ok) return access.response;
  const { me, profile } = access;
  const params = new URL(req.url).searchParams;
  const raw = params.get("cursor");
  const cursor = parseCursor(raw);
  if (raw && !cursor) return NextResponse.json({ error: "Bad cursor" }, { status: 400 });
  const page = await historyPage(profile.id, parseFilter(params), cursor, 50);
  return NextResponse.json({ ...page, me }, { headers: { "Cache-Control": "no-store" } });
}
