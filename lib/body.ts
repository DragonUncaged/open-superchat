// Request body size cap for route handlers.
//
// App Router route handlers have NO built-in body limit — unlike Pages API
// routes, which default to 1 MB via `bodyParser.sizeLimit`. `req.json()` /
// `req.text()` buffer whatever the client sends into memory before any of our
// code (signature checks included) runs, so an unauthenticated caller can push
// the process to OOM with a handful of large POSTs. Measured on a production
// build: six concurrent 60 MB posts to /api/webhook grew RSS by ~557 MB.
//
// `serverRuntimeConfig.maxDynamic` in next.config.ts used to claim this job.
// It never did anything: `serverRuntimeConfig` is a legacy Pages-Router escape
// hatch that only surfaces through `getConfig()` from `next/config` (never
// imported here), and `maxDynamic` is not a Next.js option at all. Next 15 even
// warns it is deprecated and removed in 16.
//
// So the limit is enforced here instead: read the stream ourselves and abort as
// soon as it exceeds the cap, without ever holding the oversized body.

import { NextResponse } from "next/server";

// Generous next to what any of these endpoints legitimately accept (the largest
// is a tip message, capped at 350 graphemes) while leaving room for Razorpay to
// grow its webhook payloads.
export const MAX_JSON_BYTES = 64 * 1024;
export const MAX_WEBHOOK_BYTES = 256 * 1024;

export type BodyResult =
  | { ok: true; text: string }
  | { ok: false; reason: "too_large" };

// Reads the body as text, refusing anything over `maxBytes`. Returns a result
// rather than throwing so callers pick their own status code.
export async function readTextBody(
  req: Request,
  maxBytes: number
): Promise<BodyResult> {
  // Content-Length lets us reject before reading a byte. It is only a hint —
  // absent for chunked encoding and trivially lied about — so the streaming
  // check below is the one that actually enforces the cap.
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, reason: "too_large" };
  }

  const stream = req.body;
  if (!stream) return { ok: true, text: "" };

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    // Client hung up or the stream errored — treat as an empty body; the
    // caller's JSON parse will reject it.
    return { ok: true, text: "" };
  }

  const joined = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    joined.set(c, offset);
    offset += c.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(joined) };
}

export type JsonResult<T> =
  | { ok: true; body: T }
  | { ok: false; reason: "too_large" | "invalid_json" };

export async function readJsonBody<T>(
  req: Request,
  maxBytes: number = MAX_JSON_BYTES
): Promise<JsonResult<T>> {
  const raw = await readTextBody(req, maxBytes);
  if (!raw.ok) return { ok: false, reason: "too_large" };
  try {
    return { ok: true, body: JSON.parse(raw.text) as T };
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
}

// 400 for a malformed body (unchanged from before), 413 for an oversized one.
export function bodyErrorResponse(reason: "too_large" | "invalid_json") {
  return reason === "too_large"
    ? NextResponse.json({ error: "Request body too large" }, { status: 413 })
    : NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
}
