// Where a post-login redirect is allowed to land.
//
// `?next=` is attacker-supplied (it survives into the magic-link email), so it
// must be a path on this origin and nothing else. Checking `startsWith("/")`
// alone is not enough: "//evil.com" and "/\evil.com" both start with a slash
// and both resolve to another host — `new URL("//evil.com", location.href)` is
// https://evil.com, and Next's router hard-navigates when the resolved origin
// differs from the current one. That turns the login page into an open
// redirect, which is exactly the phishing primitive you don't want on the page
// where the creator types their password.

export const DEFAULT_NEXT = "/dashboard";

export function safeNextPath(
  value: string | null | undefined,
  fallback: string = DEFAULT_NEXT
): string {
  if (typeof value !== "string" || !value) return fallback;
  if (!value.startsWith("/")) return fallback;
  // Protocol-relative ("//host") and the backslash variant browsers normalise
  // to it ("/\host").
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback;
  // A control character or newline could split the value across a header when
  // it is echoed into a Location.
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1F\x7F]/.test(value)) return fallback;
  return value;
}

// The origin the visitor typed. Not `req.url`: under `next start` that is the
// server's own idea of itself (https://localhost:3000 behind a TLS proxy), and a
// redirect built on it sends the visitor to their own machine.
export function publicOrigin(
  req: { url: string; headers: { get(name: string): string | null } },
  trustProxy: boolean
): string {
  const own = new URL(req.url);
  const forwarded = (name: string) => (trustProxy ? req.headers.get(name)?.split(",")[0].trim() : "") || "";
  const host = forwarded("x-forwarded-host") || req.headers.get("host") || own.host;
  const proto = forwarded("x-forwarded-proto") || own.protocol.replace(":", "");
  try {
    const { origin, host: parsed } = new URL(`${proto === "https" ? "https" : "http"}://${host}`);
    return parsed ? origin : own.origin;
  } catch {
    return own.origin;
  }
}
