import { NextResponse } from "next/server";
import crypto from "crypto";
import { sql, getTiers } from "@/lib/db";
import { acceptsPayments, creatorForOrder } from "@/lib/creators";
import { platformMode } from "@/lib/mode";
import { getRazorpay, razorpayConfigured } from "@/lib/razorpay";
import { tierForAmount, clampMessage, MAX_AMOUNT, DEFAULT_TIERS } from "@/lib/tiers";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { applyRetention } from "@/lib/retention";
import { validateCsrfOrigin, csrfErrorResponse } from "@/lib/csrf";
import { readJsonBody, bodyErrorResponse } from "@/lib/body";

export const runtime = "nodejs";

// Strip control chars; message/name are stored as plain text and always
// rendered as text (never innerHTML), so no HTML entities are needed.
function sanitize(s: unknown, max: number): string {
  if (typeof s !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\x00-\x08\x0B-\x1F\x7F]/g, "").trim().slice(0, max);
}

export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return csrfErrorResponse();
  }
  if (!rateLimit(`orders:${clientIp(req)}`, 10, 60_000)) {
    return NextResponse.json({ error: "Too many requests — slow down" }, { status: 429 });
  }
  if (!razorpayConfigured()) {
    return NextResponse.json({ error: "Razorpay is not configured" }, { status: 503 });
  }

  const parsed = await readJsonBody<{
    amount?: unknown;
    message?: unknown;
    name?: unknown;
    anonymous?: unknown;
    handle?: unknown;
  }>(req);
  if (!parsed.ok) return bodyErrorResponse(parsed.reason);
  const body = parsed.body ?? ({} as typeof parsed.body);

  const creator = await creatorForOrder(body.handle);
  if (!creator) {
    return platformMode() && body.handle != null
      ? NextResponse.json({ error: "That creator doesn't exist" }, { status: 404 })
      : NextResponse.json({ error: "No creator profile configured" }, { status: 503 });
  }
  // Before anything reaches Razorpay: see acceptsPayments().
  if (!acceptsPayments(creator)) {
    return NextResponse.json(
      { error: "This creator isn't accepting Super Chats yet" },
      { status: 409 }
    );
  }
  const { profile } = creator;

  const amount = Math.round(Number(body.amount));
  if (!Number.isFinite(amount) || amount < profile.min_amount || amount > MAX_AMOUNT) {
    return NextResponse.json(
      { error: `Amount must be between ₹${profile.min_amount} and ₹${MAX_AMOUNT}` },
      { status: 400 }
    );
  }

  // Authoritative tier derivation + truncation — never trust client limits (§6)
  const tiers = (await getTiers(profile.id)) ?? [];
  const tier = tierForAmount(amount, tiers.length ? tiers : DEFAULT_TIERS);
  const anonymous = Boolean(body.anonymous);
  const senderName = anonymous ? null : sanitize(body.name, 60) || null;
  const message = clampMessage(sanitize(body.message, 4000), tier);

  // Sweep abandoned orders (never paid → no value) and enforce the creator's
  // retention policy. Opportunistic, on each new order.
  await sql`
    delete from superchats
    where profile_id = ${profile.id}
      and status in ('created', 'failed')
      and created_at < now() - interval '24 hours'
  `;
  await applyRetention(profile.id);

  const amountPaise = amount * 100;
  const receipt = `sc_${crypto.randomUUID().replace(/-/g, "").slice(0, 32)}`;

  let order: { id: string };
  try {
    const response = (await getRazorpay().orders.create({
      amount: amountPaise,
      currency: profile.currency || "INR",
      receipt,
      payment_capture: true, // capture immediately — don't rely on account default
      notes: { sender: senderName ?? "Anonymous", tier: tier.name },
    })) as unknown;
    const resp = response as Record<string, unknown>;
    if (typeof resp?.id !== "string" || !resp.id.trim()) {
      console.error("razorpay order create returned invalid response:", response);
      return NextResponse.json({ error: "Could not create the payment order" }, { status: 502 });
    }
    order = resp as { id: string };
  } catch (e) {
    console.error("razorpay order create failed:", e);
    return NextResponse.json({ error: "Could not create the payment order" }, { status: 502 });
  }

  await sql`
    insert into superchats
      (profile_id, sender_name, message, amount, currency, tier_name, tier_color,
       razorpay_order_id, status, is_anonymous)
    values
      (${profile.id}, ${senderName}, ${message}, ${amountPaise}, ${profile.currency || "INR"},
       ${tier.name}, ${tier.color}, ${order.id}, 'created', ${anonymous})
  `;

  return NextResponse.json({
    orderId: order.id,
    keyId: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
    amount: amountPaise,
    currency: profile.currency || "INR",
    tierName: tier.name,
    message, // post-truncation, so the client can reflect what will be shown
  });
}
