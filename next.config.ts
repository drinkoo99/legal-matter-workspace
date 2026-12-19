import type { NextConfig } from "next";

/**
 * Security headers for every response. frame-ancestors/X-Frame-Options stop another site from
 * framing the app (e.g. tricking a client into clicking "Sign" on a hidden signing page).
 * Cross-site requests only see the origin in Referer; the public token pages set no-referrer
 * themselves, so a client link never leaks. (A global no-referrer would make browsers send
 * `Origin: null` on same-origin POSTs, which the CSRF check would rightly reject.)
 */
export const SECURITY_HEADERS = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
