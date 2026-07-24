import type { NextConfig } from "next";

// Content-Security-Policy.
//
// `script-src` must allow inline scripts: the App Router streams the RSC
// payload through inline `self.__next_f.push(...)` tags on every page, so a
// nonce-less `script-src 'self'` blocks hydration and leaves the app a dead
// static shell (buttons do nothing, Checkout never opens). The stricter
// alternative is a per-request nonce injected from middleware, but that also
// requires every route to render dynamically — statically prerendered routes
// (`/`, `/_not-found`) ship HTML with no nonce and would break instead.
//
// The app has no HTML-injection sinks (no dangerouslySetInnerHTML; sender
// names and messages are rendered as React text), so the value CSP adds here
// is controlling *where* scripts, frames, and network calls may go — which the
// host allowlists below still enforce.
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  // Razorpay Checkout is injected as a <script> by components/tip/TipPage.tsx;
  // it in turn pulls its risk-detection bundle from cdn.razorpay.com.
  "script-src 'self' 'unsafe-inline' https://*.razorpay.com",
  // Google Fonts stylesheet is <link>ed from app/layout.tsx.
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  // Creator avatars may live on any https host.
  "img-src 'self' data: blob: https:",
  // Razorpay telemetry/API + Supabase Auth and Realtime.
  "connect-src 'self' https://*.razorpay.com https://*.supabase.co wss://*.supabase.co",
  // Checkout renders its payment UI in an api.razorpay.com iframe.
  "frame-src 'self' https://*.razorpay.com",
  "worker-src 'self' blob:",
].join("; ");

// Request body size is capped in lib/body.ts, not here. This file used to carry
// `serverRuntimeConfig: { maxDynamic: 256000 }` as "the" body limit; it was a
// no-op — `serverRuntimeConfig` is a legacy Pages-Router bag that only reaches
// code through `getConfig()` from `next/config` (never imported), `maxDynamic`
// is not a Next.js option, and Next 15 warns the whole mechanism is removed in
// 16. App Router route handlers have no default body limit, so the cap has to
// be enforced while reading the stream.
const nextConfig: NextConfig = {
  headers: async () => {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          {
            key: "Permissions-Policy",
            value: "geolocation=(), microphone=(), camera=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()",
          },
          {
            key: "X-Permitted-Cross-Domain-Policies",
            value: "none",
          },
          {
            key: "Content-Security-Policy",
            value: CSP,
          },
        ],
      },
    ];
  },
  poweredByHeader: false,
};

export default nextConfig;
