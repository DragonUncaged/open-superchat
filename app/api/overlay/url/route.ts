import { NextResponse } from "next/server";
import { getSessionAdmin } from "@/lib/auth";
import { overlayToken } from "@/lib/overlay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The overlay URL for the dashboard's "Copy overlay URL" button and live
// preview. Admins only: the token lets its holder put alerts on stream (a poll
// releases them), which is more than a view-only member may do.
export async function GET() {
  const me = await getSessionAdmin();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (me.role !== "admin") {
    return NextResponse.json({ error: "View-only access — ask an admin" }, { status: 403 });
  }
  const token = overlayToken();
  return NextResponse.json(
    {
      configured: Boolean(token),
      token,
      path: token ? `/overlay?token=${encodeURIComponent(token)}` : null,
      hint: token ? null : "Set OVERLAY_TOKEN (24+ characters, e.g. `openssl rand -hex 24`) and restart",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
