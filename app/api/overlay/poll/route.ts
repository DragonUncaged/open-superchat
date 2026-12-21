import { NextResponse } from "next/server";
import {
  overlayToken,
  checkOverlayToken,
  pollBoard,
  pollOverlay,
  isMissingSchema,
  MIGRATION_HINT,
} from "@/lib/overlay";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { readJsonBody, bodyErrorResponse } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

// The OBS overlay's only data source (see lib/overlay.ts for the queue model).
//
// POST, not GET: a poll can move an alert from 'approved' to 'shown', and GETs
// get prefetched, retried and cached by things that never meant to consume
// anything. The token travels in a header, not the query string, so it stays
// out of access logs. No CSRF check: the credential is that header, which a
// cross-site page cannot set without already knowing it. There is no ambient
// cookie to ride on.
export async function POST(req: Request) {
  // Each open overlay polls ~30 times a minute, and alert + ticker + wall in two
  // scenes plus a preview is seven of them. Still hopeless for token guessing.
  if (!rateLimit(`overlay:${clientIp(req)}`, 480, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: NO_STORE });
  }
  if (!overlayToken()) {
    return NextResponse.json(
      { error: "Overlay is not configured — set OVERLAY_TOKEN (24+ characters) and restart" },
      { status: 503, headers: NO_STORE }
    );
  }
  if (!checkOverlayToken(req.headers.get("x-overlay-token"))) {
    return NextResponse.json({ error: "Invalid overlay token" }, { status: 401, headers: NO_STORE });
  }

  const parsed = await readJsonBody<{ want?: unknown; board?: unknown }>(req, 1024);
  if (!parsed.ok) return bodyErrorResponse(parsed.reason);
  const want = Number.isInteger(parsed.body?.want) ? (parsed.body.want as number) : 0;

  try {
    const result = parsed.body?.board === true ? await pollBoard(want > 0) : await pollOverlay(want);
    if (!result) {
      return NextResponse.json(
        { error: "No creator profile configured" },
        { status: 503, headers: NO_STORE }
      );
    }
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (e) {
    if (isMissingSchema(e)) {
      return NextResponse.json({ error: MIGRATION_HINT }, { status: 503, headers: NO_STORE });
    }
    throw e;
  }
}
