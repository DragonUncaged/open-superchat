import { NextResponse } from "next/server";

// CSRF protection for state-changing routes.
//
// The expected origin is derived from the REQUEST ITSELF (Host /
// X-Forwarded-Host), not from a build-time constant. `NEXT_PUBLIC_*` values are
// inlined by Next.js at build time, so a self-hoster who builds the image once
// and sets NEXT_PUBLIC_APP_URL only at run time would otherwise have every POST
// rejected with 403 — tipping, payment verification, signup and settings all
// dead, with no server-side symptom. See CLAUDE.md.
//
// Only the HOST is compared, never the scheme: the Host header carries no
// scheme, so inferring one (http for localhost, https otherwise) guesses wrong
// behind TLS-terminating proxies and breaks the same requests again. Host
// equality is what matters for CSRF anyway — a cross-site attacker cannot make
// the browser send a matching Origin, and cannot set Host or X-Forwarded-Host
// at all (both are forbidden header names for fetch/XHR).

function hostOf(value: string): string | null {
  try {
    // Bare hosts ("example.com:443") have no scheme; give the parser one.
    const url = value.includes("://") ? new URL(value) : new URL(`https://${value}`);
    return url.host.toLowerCase() || null;
  } catch {
    return null;
  }
}

// Hosts a request is allowed to claim to come from: whatever host this very
// request was addressed to, plus an explicitly configured app URL (useful when
// a reverse proxy rewrites Host to an internal name and does not forward
// X-Forwarded-Host).
function allowedHosts(req: Request): Set<string> {
  const allowed = new Set<string>();

  // X-Forwarded-Host is client-controlled without a proxy in front, exactly
  // like X-Forwarded-For — honour TRUST_PROXY the same way rate limiting does.
  if (process.env.TRUST_PROXY !== "false") {
    const fwd = req.headers.get("x-forwarded-host");
    if (fwd) {
      const h = hostOf(fwd.split(",")[0].trim());
      if (h) allowed.add(h);
    }
  }

  const host = req.headers.get("host");
  if (host) {
    const h = hostOf(host);
    if (h) allowed.add(h);
  }

  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured) {
    const h = hostOf(configured);
    if (h) allowed.add(h);
  }

  return allowed;
}

export function validateCsrfOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");

  // A state-changing request from a browser always carries at least one of
  // these; a request with neither is not something we can vouch for.
  if (!origin && !referer) return false;

  const allowed = allowedHosts(req);
  if (!allowed.size) return false;

  // "null" is what a sandboxed iframe or a redirected cross-origin request
  // sends — hostOf() would happily parse it as a hostname, so reject it first.
  if (origin) {
    if (origin === "null") return false;
    const h = hostOf(origin);
    if (!h || !allowed.has(h)) return false;
  }

  if (referer) {
    const h = hostOf(referer);
    if (!h || !allowed.has(h)) return false;
  }

  return true;
}

export function csrfErrorResponse() {
  return NextResponse.json({ error: "Request validation failed" }, { status: 403 });
}
