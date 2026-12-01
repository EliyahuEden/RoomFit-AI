/**
 * The Content-Security-Policy for every page. Scripts run only with this
 * request's nonce (Next.js adds it to its own scripts); 'strict-dynamic' lets
 * those load the code-split chunks. Nothing loads from other origins.
 *
 * Inline style attributes stay allowed: React renders some (plan positions,
 * swatch colours) and they cannot carry a nonce. They can't run script.
 */
export function contentSecurityPolicy(nonce: string, { dev, https }: { dev: boolean; https: boolean }) {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // React's development build uses eval for error overlays; production never does.
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    // The development server injects style tags without a nonce.
    "style-src": dev ? ["'self'", "'unsafe-inline'"] : ["'self'", `'nonce-${nonce}'`],
    "style-src-attr": ["'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'"],
    // Hot reload talks over a websocket in development.
    "connect-src": ["'self'", ...(dev ? ["ws:"] : [])],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const policy = Object.entries(directives).map(([name, values]) => `${name} ${values.join(" ")}`);
  if (https) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}

/** 128 random bits, base64. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}
