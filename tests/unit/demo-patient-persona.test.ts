import { beforeEach, describe, expect, it, vi } from "vitest";

// The demo Pacient (#95, #294): on the demo, the portal is always the seeded
// patient's Cont de pacient in the visitor's own demo cabinet.

vi.mock("server-only", () => ({}));
const owner = vi.fn();
vi.mock("@/lib/demo/cabinet", () => ({
  demoOwnerKey: () => owner(),
  ensureDemoCabinet: async () => ({ practiceId: "11111111-2222-3333-4444-555555555555", personas: { owner: "m-owner" } }),
}));
vi.mock("@/lib/demo/teleconsult", () => ({ keepDemoTeleconsultOpen: vi.fn() }));

const { demoPatientPortalContext } = await import("@/lib/demo/patient");
const { DEMO_BLOCKED_PAGES } = await import("@/lib/demo/blockedRoutes");
const { DEMO_PERSONAS } = await import("@/lib/demo/personas");
const { demoEntryUrl, demoLandingPath, demoNextPath, teleconsultPhonePath } = await import("@/lib/demo/entry");

describe("the demo Pacient", () => {
  beforeEach(() => {
    owner.mockResolvedValue({ key: "staff:user_x", label: "Demo" });
    process.env.DEMO_MODE = "1";
  });

  it("is the seeded patient's account of the visitor's cabinet, whatever the persona, without contact details", async () => {
    expect(await demoPatientPortalContext()).toEqual({
      clerkUserId: "demo_patient_c01_11111111-2222-3333-4444-555555555555",
    });
  });

  it("is no one off the demo or without a demo cabinet", async () => {
    owner.mockResolvedValue(null);
    expect(await demoPatientPortalContext()).toBeNull();
    owner.mockResolvedValue({ key: "staff:user_x", label: "Demo" });
    process.env.DEMO_MODE = "0";
    expect(await demoPatientPortalContext()).toBeNull();
  });

  it("is not a Membru: the cabinet personas stay five", () => {
    expect(DEMO_PERSONAS).toHaveLength(5);
  });

  it("opens the portal on the demo", () => {
    expect(DEMO_BLOCKED_PAGES.some((p) => p.startsWith("/portal"))).toBe(false);
  });
});

describe("«Deschide pe telefon» (#294)", () => {
  const id = "0E8FCD9D-8AD2-43F5-BE07-CC878E6E481F";

  it("lands on the Teleconsultație's portal page", () => {
    const url = demoEntryUrl("https://demo.neuralmed.io", "tok", { next: teleconsultPhonePath(id)!, prospect: true });
    const hash = new URLSearchParams(url.split("#")[1]);
    expect(url.startsWith("https://demo.neuralmed.io/demo/intra#")).toBe(true);
    expect(hash.get("t")).toBe("tok");
    expect(hash.get("p")).toBe("1");
    expect(demoLandingPath(hash)).toBe(`/portal/teleconsultatie/${id.toLowerCase()}`);
  });

  it("never lands anywhere else", () => {
    expect(teleconsultPhonePath("../../platform")).toBeNull();
    for (const n of ["/platform", "https://evil.example/portal/teleconsultatie/x", "/portal/teleconsultatie/not-an-id", "//evil.example"]) {
      const hash = new URLSearchParams({ t: "tok", n });
      expect(demoNextPath(hash), n).toBeNull();
      expect(demoLandingPath(hash), n).toBe("/dashboard");
    }
  });
});
