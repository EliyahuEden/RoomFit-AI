/**
 * Who is calling, as the hosting proxy saw it, passed to the API for its rate
 * limits. The API is reachable directly on some hosts, so it only believes
 * this header when it carries the shared secret, which only this server knows.
 */
export const CLIENT_HEADER = "x-roomfit-client-ip";
export const SECRET_HEADER = "x-roomfit-proxy-secret";

/**
 * The visitor's address from X-Forwarded-For. Each proxy appends the address it
 * received the request from, so the trustworthy entry is `hops` from the right;
 * anything further left was sent by the visitor and may be made up.
 */
export function clientAddress(forwardedFor: string | null, hops: number): string | null {
  if (!forwardedFor || hops < 1) return null;
  const entries = forwardedFor.split(",").map((part) => part.trim()).filter(Boolean);
  const entry = entries[entries.length - hops];
  if (!entry) return null;
  // An address only: IPv4 or IPv6, no ports, names or anything else.
  return /^[0-9a-fA-F:.]{2,45}$/.test(entry) ? entry : null;
}
