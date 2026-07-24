// SECURITY WARNING: In-memory rate limiter (per instance, per request).
// This is NOT suitable for production with multiple instances, load balancers, or serverless.
// Each instance has separate memory that resets on restart.
//
// REQUIRED FOR PRODUCTION:
// 1. Replace with Redis-based rate limiter (e.g., Upstash: https://upstash.com/)
// 2. Use a package like `@upstash/ratelimit` or similar
// 3. Update all rateLimit() calls to work with async Redis
//
// Current implementation prevents spam within a single instance, but distributed
// attackers can bypass by targeting different instances simultaneously.
// For self-hosted deployments, use a shared Redis instance instead of in-memory state.

const hits = new Map<string, number[]>();

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    hits.set(key, arr);
    return false;
  }
  arr.push(now);
  if (arr.length > 0) {
    hits.set(key, arr);
  } else {
    hits.delete(key); // Cleanup empty entries to prevent memory leak
  }
  return true;
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return fwd?.split(",")[0].trim() || "local";
}
