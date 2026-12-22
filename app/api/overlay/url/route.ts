import { NextResponse } from "next/server";
import { dashboardAccess, type Access } from "@/lib/access";
import { bodyErrorResponse, readJsonBody } from "@/lib/body";
import { overlayTokenFor, resetOverlayToken } from "@/lib/creators";
import { csrfErrorResponse, validateCsrfOrigin } from "@/lib/csrf";
import { forgetOverlayContexts } from "@/lib/overlay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function link(creator: Access) {
  const { token, resettable } = await overlayTokenFor(creator);
  return NextResponse.json(
    { token, resettable, path: `/overlay?token=${encodeURIComponent(token)}` },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// The overlay URL for the dashboard's "Copy overlay URL" button and live
// preview, made the first time it is asked for. Admins only: the token lets its
// holder put alerts on stream (a poll releases them), which is more than a
// view-only member may do.
export async function GET(req: Request) {
  const access = await dashboardAccess(req, "admin");
  return access.ok ? link(access) : access.response;
}

// { reset: true }: a new link, for when the old one leaked. The old one stops
// within 20 seconds (see overlayContext).
export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) return csrfErrorResponse();
  const access = await dashboardAccess(req, "admin");
  if (!access.ok) return access.response;
  const parsed = await readJsonBody<{ reset?: unknown }>(req, 1024);
  if (!parsed.ok) return bodyErrorResponse(parsed.reason);
  if (parsed.body?.reset !== true) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  if (!(await overlayTokenFor(access)).resettable) {
    return NextResponse.json({ error: "This link is set by OVERLAY_TOKEN — change it there" }, { status: 409 });
  }
  await resetOverlayToken(access);
  forgetOverlayContexts(access.profile.id);
  return link(access);
}
