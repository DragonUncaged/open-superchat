import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { razorpayConfigured } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Health check endpoint — only returns overall status, never exposes secret config
export async function GET() {
  let db = false;
  try {
    await sql`select 1`;
    db = true;
  } catch {
    db = false;
  }
  return NextResponse.json({
    ok: db && razorpayConfigured(),
  });
}
