import { describe, expect, it } from "vitest";

import { clientAddress } from "./client-address";

describe("clientAddress", () => {
  it("takes the entry the hosting proxy appended, not what the visitor sent", () => {
    expect(clientAddress("6.6.6.6, 203.0.113.9", 1)).toBe("203.0.113.9");
    expect(clientAddress("6.6.6.6, 203.0.113.9, 10.0.0.2", 2)).toBe("203.0.113.9");
  });

  it("accepts IPv6", () => {
    expect(clientAddress("2001:db8::1", 1)).toBe("2001:db8::1");
  });

  it("gives nothing rather than guess", () => {
    expect(clientAddress(null, 1)).toBeNull();
    expect(clientAddress("", 1)).toBeNull();
    expect(clientAddress("203.0.113.9", 2)).toBeNull();
    expect(clientAddress("203.0.113.9", 0)).toBeNull();
    expect(clientAddress("evil.example, not an address", 1)).toBeNull();
    expect(clientAddress("<script>", 1)).toBeNull();
  });
});
