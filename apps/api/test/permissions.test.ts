import { describe, expect, it } from "vitest";
import { API_KEY_PERMISSIONS, can, PERMISSIONS, ROLE_PERMISSIONS } from "../src/auth/permissions.ts";

describe("role permissions", () => {
  it("gives the owner everything in both environments", () => {
    for (const p of PERMISSIONS) {
      expect(can("OWNER", p, "LIVE")).toBe(true);
      expect(can("OWNER", p, "TEST")).toBe(true);
    }
  });

  it("keeps admins out of security settings only", () => {
    expect(can("ADMIN", "security:write", "LIVE")).toBe(false);
    expect([...PERMISSIONS].filter((p) => !can("ADMIN", p, "LIVE"))).toEqual(["security:write"]);
  });

  it("lets developers move money in TEST but not LIVE", () => {
    expect(can("DEVELOPER", "payments:write", "TEST")).toBe(true);
    expect(can("DEVELOPER", "payments:write", "LIVE")).toBe(false);
    expect(can("DEVELOPER", "developer:write", "LIVE")).toBe(true);
    expect(can("DEVELOPER", "payouts:write", "TEST")).toBe(false);
  });

  it("makes viewers read-only", () => {
    expect([...ROLE_PERMISSIONS.VIEWER].every((p) => p.endsWith(":read"))).toBe(true);
  });

  it("lets only support, admins and owners review fraud", () => {
    const reviewers = (Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]).filter((r) => can(r, "risk:review", "LIVE"));
    expect(reviewers.sort()).toEqual(["ADMIN", "OWNER", "SUPPORT"]);
  });

  it("never lets an API key manage keys, webhooks, security or reviews", () => {
    for (const p of ["developer:read", "developer:write", "security:read", "security:write", "risk:review"] as const) {
      expect(API_KEY_PERMISSIONS.has(p)).toBe(false);
    }
  });
});
