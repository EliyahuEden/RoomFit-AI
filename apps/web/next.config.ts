import type { NextConfig } from "next";

// The browser only ever talks to the web origin; Next forwards /api to FastAPI.
// This keeps the API without any CORS permissions.
const apiOrigin = process.env.ROOMFIT_API_ORIGIN ?? "http://127.0.0.1:8100";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Lets the end-to-end run build into its own folder, apart from a running dev server.
  distDir: process.env.ROOMFIT_DIST_DIR ?? ".next",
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
        ],
      },
    ];
  },
};

export default nextConfig;
