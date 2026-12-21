import { NextResponse } from "next/server";
import { sql, getProfile } from "@/lib/db";
import { verifyWebhookSignature } from "@/lib/razorpay";
import { gatedStatus } from "@/lib/moderation";
import { readTextBody, MAX_WEBHOOK_BYTES, bodyErrorResponse } from "@/lib/body";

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
  // Capped read: this endpoint is unauthenticated until the signature check
  // below, so an uncapped req.text() lets anyone buffer arbitrary memory here.
  const body = await readTextBody(req, MAX_WEBHOOK_BYTES);
  if (!body.ok) return bodyErrorResponse(body.reason);
  const rawBody = body.text; // raw body — hash exactly what was sent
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
    // Trim and validate strings
    const orderId = payment?.order_id?.trim();
    const paymentId = payment?.id?.trim();
    if (
      !orderId ||
      typeof payment?.order_id !== "string" ||
      !paymentId ||
      typeof payment?.id !== "string" ||
      typeof payment?.amount !== "number" ||
      payment?.amount <= 0
    ) {
      return NextResponse.json({ ok: true }); // Malformed payload; ignore
    }

    // Fetch the expected superchat row to verify amount matches (defense-in-depth)
    const expected = await sql<{ id: string; amount: number }[]>`
      select id, amount from superchats
      where razorpay_order_id = ${orderId}
      limit 1
    `;
    if (!expected.length) {
      // Money was captured but there is no row to attach it to: the order was
      // swept, or wasn't created by this app (the webhook receives every
      // payment on the Razorpay account). Nothing to show, but say so: this is
      // a payment the creator would otherwise never hear about.
      console.warn(
        `webhook: captured ${paymentId} (${payment.amount} paise) for order ${orderId} with no superchat row`
      );
      return NextResponse.json({ ok: true });
    }
    if (expected[0].amount !== payment.amount) {
      // Amount mismatch — log but don't update (webhook signed, so this is rare)
      console.error(`webhook amount mismatch: expected ${expected[0].amount}, got ${payment.amount}`);
      return NextResponse.json({ ok: true });
    }

    const profile = await getProfile();
    const status = profile ? gatedStatus(profile, payment.amount) : "paid";
    const fee =
      Number.isInteger(payment.fee) && (payment.fee as number) >= 0 ? (payment.fee as number) : null;

    // First transition only — re-delivered webhooks match zero rows.
    const advanced = await sql<{ id: string }[]>`
      update superchats
      set status = ${status},
          razorpay_payment_id = ${paymentId},
          razorpay_fee = ${fee},
          paid_at = coalesce(paid_at, now())
      where razorpay_order_id = ${orderId}
        and status in ('created', 'paid', 'failed')
        and (razorpay_payment_id is null or razorpay_payment_id = ${paymentId})
      returning id
    `;

    if (!advanced.length && fee !== null) {
      // /api/verify normally gets here first (the browser calls it the moment
      // Checkout returns) and has already moved the row to 'approved', so the
      // transition above matches nothing. The fee only ever arrives in this
      // webhook, so record it anyway: status untouched, first write wins.
      await sql`
        update superchats set razorpay_fee = ${fee}
        where razorpay_order_id = ${orderId}
          and razorpay_payment_id = ${paymentId}
          and razorpay_fee is null
      `;
    }

    if (advanced.length && status === "approved") {
      // TODO(milestone 6): Supabase Realtime Broadcast to overlay:{profile_id}
      // once SUPABASE_SERVICE_ROLE_KEY is configured. NOTE: /api/verify usually
      // performs the first transition into 'approved', in which case this
      // branch never runs. The broadcast must fire from whichever path
      // advanced the row, not only from here.
    }
    return NextResponse.json({ ok: true });
  }

  if (event.event === "payment.failed") {
    // Mark the row, don't delete it: "failed" is not final at Razorpay. When a
    // bank doesn't answer, Razorpay times the payment out as failed after ~10
    // minutes, then keeps polling the bank for up to 3 days and moves it to
    // authorized → captured if the bank reports success (late authorisation).
    // UPI retries produce the same failed-then-captured sequence. Both
    // payment.captured above and /api/verify advance a 'failed' row; a deleted
    // one is dropped as an unknown order, so the viewer pays and the message
    // never exists. Rows that stay unpaid are still removed by the 24h sweep
    // in /api/orders. The status guard means a late, out-of-order failure for
    // one attempt never touches a row another attempt already paid.
    const payload = event.payload as { payment?: { entity?: unknown } } | undefined;
    const payment = payload?.payment?.entity as PaymentEntity | undefined;
    const orderId = typeof payment?.order_id === "string" ? payment.order_id.trim() : "";
    if (orderId) {
      await sql`
        update superchats set status = 'failed'
        where razorpay_order_id = ${orderId} and status = 'created'
      `;
    }
    return NextResponse.json({ ok: true });
  }

  if (event.event === "refund.processed") {
    // Razorpay refund.processed has refund in payload, not payment
    const payload = event.payload as { refund?: { entity?: unknown } } | undefined;
    const refund = payload?.refund?.entity as RefundEntity | undefined;
    const paymentId = refund?.payment_id?.trim();
    if (paymentId) {
      // Any row money actually reached. 'shown' and 'hidden' are included:
      // a refund after the overlay displayed the message (or the creator hid
      // it) must still come out of earnings, which count 'shown'
      // (technical-design.md §8).
      await sql`
        update superchats set status = 'refunded'
        where razorpay_payment_id = ${paymentId}
          and status in ('paid', 'approved', 'shown', 'hidden')
      `;
    }
    return NextResponse.json({ ok: true });
  }

  if (event.event === "payment.refunded") {
    // payment.refunded includes payment in payload
    const payload = event.payload as { payment?: { entity?: unknown } } | undefined;
    const payment = payload?.payment?.entity as PaymentEntity | undefined;
    const paymentId = payment?.id?.trim();
    if (paymentId) {
      // Any row money actually reached. 'shown' and 'hidden' are included:
      // a refund after the overlay displayed the message (or the creator hid
      // it) must still come out of earnings, which count 'shown'
      // (technical-design.md §8).
      await sql`
        update superchats set status = 'refunded'
        where razorpay_payment_id = ${paymentId}
          and status in ('paid', 'approved', 'shown', 'hidden')
      `;
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: true, ignored: event.event });
}
