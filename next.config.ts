import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Security: limit request body size to prevent memory exhaustion
  serverRuntimeConfig: {
    maxDynamic: 256000, // 256 KB for dynamic routes (JSON payloads)
  },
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
            value: "default-src 'self'; script-src 'self' https://checkout.razorpay.com; frame-src 'self' https://checkout.razorpay.com; connect-src 'self' https://checkout.razorpay.com https://api.razorpay.com; style-src 'self' 'unsafe-inline'",
          },
        ],
      },
    ];
  },
  poweredByHeader: false,
};

export default nextConfig;
