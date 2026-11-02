import { afterEach, describe, expect, it, vi } from "vitest";

import { isSuperAdmin, platformCaps } from "@/lib/auth/platform-capabilities";

describe("platformCaps", () => {
  it("superAdmin sees everything", () => {
    const c = platformCaps({ isSuperAdmin: true, platformRole: null });
    expect(c).toMatchObject({
      isSuperAdmin: true,
      clients: true,
      users: true,
      billing: true,
      campaigns: true,
      databases: true,
      workflows: true,
      reception: true,
      support: true,
    });
  });

  it("Suport (#225): superAdmin and Vânzări", () => {
    expect(platformCaps({ isSuperAdmin: false, platformRole: "sales" }).support).toBe(true);
    expect(platformCaps({ isSuperAdmin: false, platformRole: "marketer" }).support).toBe(false);
    expect(platformCaps({ isSuperAdmin: false, platformRole: "financial" }).support).toBe(false);
  });

  describe("Teleconsultații (#250)", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("superAdmin and Vânzări, while telemedicine is on", () => {
      vi.stubEnv("TELEMEDICINE_ENABLED", "1");
      expect(platformCaps({ isSuperAdmin: true, platformRole: null }).telemedicine).toBe(true);
      expect(platformCaps({ isSuperAdmin: false, platformRole: "sales" }).telemedicine).toBe(true);
      expect(platformCaps({ isSuperAdmin: false, platformRole: "marketer" }).telemedicine).toBe(false);
      expect(platformCaps({ isSuperAdmin: false, platformRole: "financial" }).telemedicine).toBe(false);
    });

    it("nobody while telemedicine is off", () => {
      vi.stubEnv("TELEMEDICINE_ENABLED", "");
      vi.stubEnv("DEMO_MODE", "");
      expect(platformCaps({ isSuperAdmin: true, platformRole: null }).telemedicine).toBe(false);
    });
  });

  it("the reception lab (Configurare recepție) is superAdmin-only", () => {
    for (const platformRole of ["marketer", "sales", "financial"] as const) {
      expect(platformCaps({ isSuperAdmin: false, platformRole }).reception).toBe(false);
    }
  });

  it("workflows (Automatizări) are superAdmin-only", () => {
    for (const platformRole of ["marketer", "sales", "financial"] as const) {
      expect(platformCaps({ isSuperAdmin: false, platformRole }).workflows).toBe(false);
    }
  });

  it("marketer: users + campaigns only", () => {
    const c = platformCaps({ isSuperAdmin: false, platformRole: "marketer" });
    expect(c.users).toBe(true);
    expect(c.campaigns).toBe(true);
    expect(c.clients).toBe(false);
    expect(c.billing).toBe(false);
    expect(c.databases).toBe(false);
  });

  it("sales: clients + users", () => {
    const c = platformCaps({ isSuperAdmin: false, platformRole: "sales" });
    expect(c.clients).toBe(true);
    expect(c.users).toBe(true);
    expect(c.billing).toBe(false);
    expect(c.campaigns).toBe(false);
  });

  it("financial: clients + billing", () => {
    const c = platformCaps({ isSuperAdmin: false, platformRole: "financial" });
    expect(c.clients).toBe(true);
    expect(c.billing).toBe(true);
    expect(c.users).toBe(false);
    expect(c.campaigns).toBe(false);
  });
});

describe("isSuperAdmin", () => {
  const original = process.env.SUPERADMIN_CLERK_IDS;
  afterEach(() => {
    process.env.SUPERADMIN_CLERK_IDS = original;
  });

  it("matches an id in the allowlist (comma + space tolerant)", () => {
    process.env.SUPERADMIN_CLERK_IDS = "user_a, user_b ,user_c";
    expect(isSuperAdmin("user_b")).toBe(true);
    expect(isSuperAdmin("user_c")).toBe(true);
  });

  it("rejects unknown ids and empty input", () => {
    process.env.SUPERADMIN_CLERK_IDS = "user_a";
    expect(isSuperAdmin("user_z")).toBe(false);
    expect(isSuperAdmin("")).toBe(false);
    expect(isSuperAdmin(null)).toBe(false);
    expect(isSuperAdmin(undefined)).toBe(false);
  });

  it("is empty-safe when the env var is unset", () => {
    delete process.env.SUPERADMIN_CLERK_IDS;
    expect(isSuperAdmin("user_a")).toBe(false);
  });
});
