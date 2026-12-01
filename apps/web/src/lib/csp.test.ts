import { describe, expect, it } from "vitest";

import { contentSecurityPolicy, newNonce } from "./csp";

const directive = (policy: string, name: string) =>
  policy.split("; ").find((part) => part.startsWith(`${name} `));

describe("contentSecurityPolicy", () => {
  const production = contentSecurityPolicy("abc", { dev: false, https: true });

  it("runs only scripts carrying this request's nonce in production", () => {
    expect(directive(production, "script-src")).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(production).not.toContain("unsafe-eval");
    expect(directive(production, "style-src")).toBe("style-src 'self' 'nonce-abc'");
  });

  it("allows nothing from other origins, no plugins, no framing", () => {
    expect(production).not.toMatch(/https?:\/\//);
    expect(directive(production, "object-src")).toBe("object-src 'none'");
    expect(directive(production, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(production, "base-uri")).toBe("base-uri 'none'");
    expect(directive(production, "connect-src")).toBe("connect-src 'self'");
  });

  it("upgrades insecure requests only on https", () => {
    expect(production).toContain("upgrade-insecure-requests");
    expect(contentSecurityPolicy("abc", { dev: false, https: false })).not.toContain("upgrade-insecure-requests");
  });

  it("relaxes only what the development server needs", () => {
    const dev = contentSecurityPolicy("abc", { dev: true, https: false });
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(directive(dev, "connect-src")).toBe("connect-src 'self' ws:");
  });
});

describe("newNonce", () => {
  it("is 128 random bits and different every time", () => {
    const nonces = new Set(Array.from({ length: 50 }, newNonce));
    expect(nonces.size).toBe(50);
    for (const nonce of nonces) expect(atob(nonce)).toHaveLength(16);
  });
});
