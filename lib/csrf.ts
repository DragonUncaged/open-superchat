import { NextResponse } from "next/server";

// Basic CSRF protection: validate that requests come from the same origin
// and have appropriate headers. Works with SameSite cookies and origin validation.
export function validateCsrfOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

  try {
    const appBaseUrl = new URL(appUrl);

    // Origin header validation - if present, must match exactly
    if (origin) {
      const originUrl = new URL(origin);
      if (originUrl.origin !== appBaseUrl.origin) {
        return false;
      }
    }

    // Referer header validation - if present, must match app domain
    if (referer) {
      const refererUrl = new URL(referer);
      if (refererUrl.origin !== appBaseUrl.origin) {
        return false;
      }
    }

    // At least one header (origin or referer) should be present for state-changing operations
    if (!origin && !referer) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function csrfErrorResponse() {
  return NextResponse.json(
    { error: "Request validation failed" },
    { status: 403 }
  );
}
