import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { razorpayConfigured } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    db,
    razorpay: razorpayConfigured(),
    razorpayKeyId: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? null,
    webhookSecret: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
    supabaseKeys: Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY
    ),
  });
}
