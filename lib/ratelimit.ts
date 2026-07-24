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

type Bucket = { times: number[]; expires: number };

const hits = new Map<string, Bucket>();

// The key is derived from a client-controlled header (see clientIp), so an
// attacker can mint unlimited distinct keys. Without a ceiling the Map grows
// until the process runs out of memory. Past MAX_KEYS, new keys collapse into
// one shared bucket: memory stays bounded and legitimate traffic still flows
// (under an aggregate cap) instead of every request being rejected.
const MAX_KEYS = 20_000;
const OVERFLOW_KEY = "__overflow__";
const OVERFLOW_FACTOR = 50;
const SWEEP_INTERVAL_MS = 60_000;

let lastSweep = 0;

function dropExpired(now: number) {
  for (const [k, b] of hits) {
    if (b.expires <= now) hits.delete(k);
  }
}

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();

  if (now - lastSweep >= SWEEP_INTERVAL_MS) {
    lastSweep = now;
    dropExpired(now);
  }

  if (!hits.has(key) && hits.size >= MAX_KEYS) {
    dropExpired(now); // one more chance before falling back
    if (!hits.has(key) && hits.size >= MAX_KEYS) {
      return consume(OVERFLOW_KEY, limit * OVERFLOW_FACTOR, windowMs, now);
    }
  }

  return consume(key, limit, windowMs, now);
}

function consume(key: string, limit: number, windowMs: number, now: number): boolean {
  const times = (hits.get(key)?.times ?? []).filter((t) => now - t < windowMs);
  if (times.length >= limit) {
    hits.set(key, { times, expires: now + windowMs });
    return false;
  }
  times.push(now);
  hits.set(key, { times, expires: now + windowMs });
  return true;
}

// X-Forwarded-For is set by the client unless a reverse proxy in front of the
// app overwrites it. Trusting it lets anyone bypass every limit by rotating the
// header, so operators exposing Next.js directly to the internet should set
// TRUST_PROXY=false — all callers then share one bucket, which is coarse but
// cannot be spoofed.
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6 = /^[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}$/;

export function clientIp(req: Request): string {
  if (process.env.TRUST_PROXY === "false") return "local";

  const fwd = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip");
  if (!fwd) return "local";

  const ip = fwd.split(",")[0].trim().toLowerCase();
  if (ip.length > 45) return "local";
  return IPV4.test(ip) || IPV6.test(ip) ? ip : "local";
}
