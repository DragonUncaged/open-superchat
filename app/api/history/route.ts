import { NextResponse } from "next/server";
import { getProfile } from "@/lib/db";
import { getSessionAdmin } from "@/lib/auth";
import { historyPage, parseFilter } from "@/lib/history";
import { parseCursor } from "@/lib/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/history?status=&range=&q=&cursor=. Any dashboard member.
export async function GET(req: Request) {
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const raw = params.get("cursor");
  const cursor = parseCursor(raw);
  if (raw && !cursor) return NextResponse.json({ error: "Bad cursor" }, { status: 400 });
  const profile = await getProfile();
  if (!profile) return NextResponse.json({ error: "No profile" }, { status: 404 });
  const page = await historyPage(profile.id, parseFilter(params), cursor, 50);
  return NextResponse.json({ ...page, me }, { headers: { "Cache-Control": "no-store" } });
}
