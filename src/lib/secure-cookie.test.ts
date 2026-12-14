import { describe, expect, it } from "vitest";
import { secureCookie } from "@/lib/secure-cookie";

describe("secure cookie", () => {
  it("follows COOKIE_SECURE, and otherwise production", () => {
    expect(secureCookie({})).toBe(false);
    expect(secureCookie({ NODE_ENV: "production" })).toBe(true);
    expect(secureCookie({ NODE_ENV: "production", COOKIE_SECURE: "false" })).toBe(false);
    expect(secureCookie({ NODE_ENV: "development", COOKIE_SECURE: "true" })).toBe(true);
  });
});
