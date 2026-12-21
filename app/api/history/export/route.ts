import { NextResponse } from "next/server";
import { getProfile } from "@/lib/db";
import { getSessionAdmin } from "@/lib/auth";
import { historyPage, parseFilter } from "@/lib/history";
import { csvRow, parseCursor, type Cursor } from "@/lib/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BATCH = 1000;
const HEADER = csvRow([
  "Date (IST)", "Sender", "Amount", "Currency", "Razorpay fee", "Tier", "Status",
  "Message", "Payment ID",
]);

// Same filters as /api/history, every matching row. Fetched one batch per pull,
// so memory stays flat and a slow download never holds a DB connection.
export async function GET(req: Request) {
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const profile = await getProfile();
  if (!profile) return NextResponse.json({ error: "No profile" }, { status: 404 });

  const filter = parseFilter(new URL(req.url).searchParams);
  const enc = new TextEncoder();
  let cursor: Cursor | null = null;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode("\uFEFF" + HEADER)); // BOM: Excel needs it to read UTF-8
    },
    async pull(c) {
      const { rows, next } = await historyPage(profile.id, filter, cursor, BATCH);
      if (rows.length) {
        c.enqueue(enc.encode(rows.map((r) => csvRow([
          r.local_at,
          r.is_anonymous || !r.sender_name ? "Anonymous" : r.sender_name,
          r.amount / 100,
          r.currency,
          r.razorpay_fee === null ? null : r.razorpay_fee / 100,
          r.tier_name,
          r.status === "paid" ? "held" : r.status === "approved" ? "queued" : r.status,
          r.message,
          r.razorpay_payment_id,
        ])).join("")));
      }
      cursor = parseCursor(next);
      if (!cursor) c.close();
    },
  });
  const day = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="superchats-${day}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
