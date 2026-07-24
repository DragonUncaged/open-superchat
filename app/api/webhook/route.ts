import { NextResponse } from "next/server";
import { sql, getProfile } from "@/lib/db";
import { verifyWebhookSignature } from "@/lib/razorpay";
import { gatedStatus } from "@/lib/moderation";

export const runtime = "nodejs";

type PaymentEntity = {
  id: string;
  order_id: string;
  amount: number;
  fee?: number | null;
};

type RefundEntity = {
  id: string;
  payment_id: string;
};

// Authoritative path (technical-design.md §5): Razorpay calls this even if the
// viewer's browser closed. Idempotent on razorpay_payment_id / status.
export async function POST(req: Request) {
  const rawBody = await req.text(); // raw body — hash exactly what was sent
  const signature = req.headers.get("x-razorpay-signature");

  if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
    console.warn("webhook received but RAZORPAY_WEBHOOK_SECRET is not set");
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  if (!signature || !verifyWebhookSignature(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  let event: { event: string; payload?: Record<string, unknown> };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (event.event === "payment.captured") {
    const payload = event.payload as { payment?: { entity?: unknown } } | undefined;
    const payment = payload?.payment?.entity as PaymentEntity | undefined;
    if (
      !payment?.order_id ||
      typeof payment?.order_id !== "string" ||
      !payment?.order_id.trim() ||
      typeof payment?.id !== "string" ||
      !payment?.id.trim() ||
      typeof payment?.amount !== "number" ||
      payment?.amount <= 0
    ) {
      return NextResponse.json({ ok: true }); // Malformed payload; ignore
    }

    // Fetch the expected superchat row to verify amount matches (defense-in-depth)
    const expected = await sql<{ id: string; amount: number }[]>`
      select id, amount from superchats
      where razorpay_order_id = ${payment.order_id}
      limit 1
    `;
    if (!expected.length) {
      return NextResponse.json({ ok: true }); // Unknown order; ignore
    }
    if (expected[0].amount !== payment.amount) {
      // Amount mismatch — log but don't update (webhook signed, so this is rare)
      console.error(`webhook amount mismatch: expected ${expected[0].amount}, got ${payment.amount}`);
      return NextResponse.json({ ok: true });
    }

    const profile = await getProfile();
    const status = profile ? gatedStatus(profile, payment.amount) : "paid";

    // First transition only — re-delivered webhooks match zero rows.
    const advanced = await sql<{ id: string }[]>`
      update superchats
      set status = ${status},
          razorpay_payment_id = ${payment.id},
          razorpay_fee = ${payment.fee ?? null},
          paid_at = coalesce(paid_at, now())
      where razorpay_order_id = ${payment.order_id}
        and status in ('created', 'paid', 'failed')
        and (razorpay_payment_id is null or razorpay_payment_id = ${payment.id})
      returning id
    `;

    if (advanced.length && status === "approved") {
      // TODO(milestone 6): Supabase Realtime Broadcast to overlay:{profile_id}
      // once SUPABASE_SERVICE_ROLE_KEY is configured.
    }
    return NextResponse.json({ ok: true });
  }

  if (event.event === "payment.failed") {
    // No money moved → don't keep the row at all. Only ever removes a row that
    // never advanced past 'created', so a captured payment is never deleted.
    const payload = event.payload as { payment?: { entity?: unknown } } | undefined;
    const payment = payload?.payment?.entity as PaymentEntity | undefined;
    if (payment?.order_id && typeof payment.order_id === "string" && payment.order_id.trim()) {
      await sql`
        delete from superchats
        where razorpay_order_id = ${payment.order_id} and status = 'created'
      `;
    }
    return NextResponse.json({ ok: true });
  }

  if (event.event === "refund.processed") {
    // Razorpay refund.processed has refund in payload, not payment
    const payload = event.payload as { refund?: { entity?: unknown } } | undefined;
    const refund = payload?.refund?.entity as RefundEntity | undefined;
    if (refund?.payment_id && typeof refund.payment_id === "string" && refund.payment_id.trim()) {
      await sql`
        update superchats set status = 'refunded'
        where razorpay_payment_id = ${refund.payment_id}
      `;
    }
    return NextResponse.json({ ok: true });
  }

  if (event.event === "payment.refunded") {
    // payment.refunded includes payment in payload
    const payload = event.payload as { payment?: { entity?: unknown } } | undefined;
    const payment = payload?.payment?.entity as PaymentEntity | undefined;
    if (payment?.id && typeof payment.id === "string" && payment.id.trim()) {
      await sql`
        update superchats set status = 'refunded'
        where razorpay_payment_id = ${payment.id}
      `;
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: true, ignored: event.event });
}
