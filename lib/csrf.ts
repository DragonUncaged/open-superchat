import { NextResponse } from "next/server";

// Basic CSRF protection: validate that requests come from the same origin
// and have appropriate headers. Works with SameSite cookies and origin validation.
export function validateCsrfOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

  // Allow requests from the same origin or when no origin header (can happen on same-origin requests)
  if (origin && !origin.startsWith(appUrl)) {
    return false;
  }

  // If referer is present, validate it matches the app domain
  if (referer) {
    try {
      const refererUrl = new URL(referer);
      const appBaseUrl = new URL(appUrl);
      if (refererUrl.origin !== appBaseUrl.origin) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return true;
}

export function csrfErrorResponse() {
  return NextResponse.json(
    { error: "Request validation failed" },
    { status: 403 }
  );
}
