import { NextResponse, type NextRequest } from "next/server";

import { CLIENT_HEADER, SECRET_HEADER, clientAddress } from "@/lib/client-address";
import { contentSecurityPolicy, newNonce } from "@/lib/csp";

/**
 * Pages get a fresh nonce and Content-Security-Policy. API requests, which
 * Next forwards to FastAPI, get the visitor's address for rate limits.
 */
export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) return forwardToApi(request);

  const nonce = newNonce();
  const https =
    request.headers.get("x-forwarded-proto") === "https" || request.nextUrl.protocol === "https:";
  const policy = contentSecurityPolicy(nonce, { dev: process.env.NODE_ENV === "development", https });

  // Next.js reads the nonce from the request's policy while rendering.
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

function forwardToApi(request: NextRequest) {
  const headers = new Headers(request.headers);
  // Whatever a visitor sent under these names is dropped.
  headers.delete(CLIENT_HEADER);
  headers.delete(SECRET_HEADER);
  const secret = process.env.ROOMFIT_PROXY_SECRET;
  const hops = Number(process.env.ROOMFIT_PROXY_HOPS ?? "1");
  const address = clientAddress(request.headers.get("x-forwarded-for"), hops);
  if (secret && address) {
    headers.set(CLIENT_HEADER, address);
    headers.set(SECRET_HEADER, secret);
  }
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    {
      // Pages and API calls; not static files.
      source: "/((?!_next/static|_next/image|icon.svg|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
