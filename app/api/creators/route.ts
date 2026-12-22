import { NextResponse } from "next/server";
import { MEMBERS_HINT } from "@/lib/access";
import { getSessionUser } from "@/lib/auth";
import { bodyErrorResponse, readJsonBody } from "@/lib/body";
import { createCreator } from "@/lib/creators";
import { csrfErrorResponse, validateCsrfOrigin } from "@/lib/csrf";
import { isMissingSchema } from "@/lib/db";
import { handleProblem, normalizeHandle } from "@/lib/handle";
import { signupOpen } from "@/lib/mode";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { cleanText } from "@/lib/text";

export const runtime = "nodejs";

// A signed-in account makes its own page: username + display name.
export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) return csrfErrorResponse();
  if (!signupOpen()) return NextResponse.json({ error: "New pages aren't open yet" }, { status: 403 });
  if (!rateLimit(`creators:${clientIp(req)}`, 10, 60_000)) {
    return NextResponse.json({ error: "Too many attempts — try again in a minute" }, { status: 429 });
  }
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const parsed = await readJsonBody<{ handle?: unknown; display_name?: unknown }>(req);
  if (!parsed.ok) return bodyErrorResponse(parsed.reason);
  const displayName = cleanText(parsed.body?.display_name, 60);
  if (!displayName) return NextResponse.json({ error: "Enter the name viewers will see" }, { status: 400 });
  const handle = normalizeHandle(parsed.body?.handle);
  const problem = handleProblem(handle);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  try {
    const made = await createCreator(user, { handle, displayName });
    if (made.ok) return NextResponse.json({ id: made.id, handle: made.handle }, { status: 201 });
    return NextResponse.json(
      { error: made.reason === "taken" ? "That username is taken" : "You already have a page" },
      { status: 409 }
    );
  } catch (e) {
    if (isMissingSchema(e)) return NextResponse.json({ error: MEMBERS_HINT }, { status: 503 });
    throw e;
  }
}
