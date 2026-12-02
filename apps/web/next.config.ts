import type { NextConfig } from "next";

// The browser only ever talks to the web origin; Next forwards /api to FastAPI.
// This keeps the API without any CORS permissions.
const apiOrigin = process.env.ROOMFIT_API_ORIGIN ?? "http://127.0.0.1:8100";
// On a host the default would quietly send every API call to localhost.
if (process.env.RENDER && !process.env.ROOMFIT_API_ORIGIN) {
  throw new Error("Set ROOMFIT_API_ORIGIN to the API's public https address, then rebuild.");
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Lets the end-to-end run build into its own folder, apart from a running dev server.
  distDir: process.env.ROOMFIT_DIST_DIR ?? ".next",
  experimental: {
    // Requests pass through src/proxy.ts, which cuts bodies at 10 MB by default.
    // Photos go up to 15 MB and 3D models to 20 MB; the API enforces each limit.
    proxyClientMaxBodySize: "21mb",
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiOrigin}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          // Nothing here uses these; a script that got in could not either.
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
