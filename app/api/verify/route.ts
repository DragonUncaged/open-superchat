import { NextResponse } from "next/server";
import { sql, type ProfileRow } from "@/lib/db";
import { verifyCheckoutSignature, getRazorpay } from "@/lib/razorpay";
import { gatedStatus } from "@/lib/moderation";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";
import { readJsonBody, bodyErrorResponse } from "@/lib/body";

export const runtime = "nodejs";

// UX fast-path after Checkout returns. The webhook remains the source of
// truth; this also applies the moderation gate so local dev works before a
// webhook is configured.
//
// PAYWALL DEFENCE — a message only goes live if ALL of these hold:
//   1. the checkout signature is valid (HMAC with the key secret);
//   2. Razorpay's own ledger confirms the payment is captured/authorized;
//   3. it belongs to THIS order and the amount matches what we charged.
// A valid signature alone is not trusted — we re-read the payment server-side,
// so a forged or replayed client callback can never mark a row paid.
export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return csrfErrorResponse();
  }
  if (!rateLimit(`verify:${clientIp(req)}`, 20, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const parsed = await readJsonBody<{
    razorpay_order_id?: string;
    razorpay_payment_id?: string;
    razorpay_signature?: string;
  }>(req);
  if (!parsed.ok) return bodyErrorResponse(parsed.reason);
  const body = parsed.body ?? ({} as typeof parsed.body);

  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body;
  // Must be strings, not just truthy: Buffer.from() on a number throws, which
  // would turn a malformed callback into a 500 inside the signature check.
  if (
    typeof razorpay_order_id !== "string" ||
    typeof razorpay_payment_id !== "string" ||
    typeof razorpay_signature !== "string" ||
    !razorpay_order_id ||
    !razorpay_payment_id ||
    !razorpay_signature
  ) {
    return NextResponse.json({ error: "Missing payment fields" }, { status: 400 });
  }

  if (!verifyCheckoutSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    return NextResponse.json({ error: "Signature verification failed" }, { status: 400 });
  }

  // The moderation rules are those of the creator this order was for.
  const rows = await sql<
    ({ id: string; amount: number } & Pick<ProfileRow, "moderation_mode" | "hold_below_amount">)[]
  >`
    select s.id, s.amount, p.moderation_mode, p.hold_below_amount
    from superchats s left join profiles p on p.id = s.profile_id
    where s.razorpay_order_id = ${razorpay_order_id} limit 1
  `;
  if (!rows.length) {
    return NextResponse.json({ error: "Unknown order" }, { status: 404 });
  }
  const row = rows[0];

  // Authoritative re-check against Razorpay — never trust the client's word
  // that the payment succeeded.
  let payment: { status?: unknown; order_id?: unknown; amount?: unknown };
  try {
    payment = (await getRazorpay().payments.fetch(razorpay_payment_id)) as typeof payment;
  } catch (e) {
    console.error("verify: could not fetch payment from Razorpay", e);
    return NextResponse.json({ error: "Could not confirm payment" }, { status: 502 });
  }

  // Strict type validation of response
  if (
    typeof payment?.status !== "string" ||
    typeof payment?.order_id !== "string" ||
    typeof payment?.amount !== "number"
  ) {
    console.error("verify: invalid payment response structure from Razorpay");
    return NextResponse.json({ error: "Could not confirm payment" }, { status: 502 });
  }

  const paidOk = payment.status === "captured" || payment.status === "authorized";
  if (
    !paidOk ||
    payment.order_id !== razorpay_order_id ||
    Number(payment.amount) !== Number(row.amount)
  ) {
    return NextResponse.json({ error: "Payment not verified" }, { status: 400 });
  }

  const status = gatedStatus(row, row.amount);
  // Never downgrade a row the webhook already advanced; unique payment_id also
  // blocks reusing one payment across orders.
  await sql`
    update superchats
    set status = ${status},
        razorpay_payment_id = coalesce(razorpay_payment_id, ${razorpay_payment_id}),
        paid_at = coalesce(paid_at, now())
    where id = ${row.id} and status in ('created', 'failed', 'paid')
  `;

  return NextResponse.json({ ok: true, status });
}
