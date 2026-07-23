import { NextResponse } from "next/server";
import { getSessionAdmin } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const admin = await getSessionAdmin();
  if (!admin) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  return NextResponse.json(admin);
}
