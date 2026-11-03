import { beforeEach, describe, expect, it, vi } from "vitest";

// The Pacient persona (#95): on the demo, the portal reads the seeded
// patient's Cont de pacient in the visitor's own demo cabinet.

vi.mock("server-only", () => ({}));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined) }) }));
const owner = vi.fn();
vi.mock("@/lib/demo/cabinet", () => ({
  demoOwnerKey: () => owner(),
  ensureDemoCabinet: async () => ({ practiceId: "11111111-2222-3333-4444-555555555555", personas: {} }),
}));

const { demoPatientPortalContext, isDemoPatient } = await import("@/lib/demo/patient");
const { DEMO_BLOCKED_PAGES } = await import("@/lib/demo/blockedRoutes");
const { DEMO_PATIENT, DEMO_PERSONAS } = await import("@/lib/demo/personas");

describe("the demo Pacient persona", () => {
  beforeEach(() => {
    jar.clear();
    owner.mockResolvedValue({ key: "staff:user_x", label: "Demo" });
    process.env.DEMO_MODE = "1";
  });

  it("reads the seeded patient's account of the visitor's cabinet, without contact details", async () => {
    jar.set("nm_demo_persona", "patient");
    expect(await isDemoPatient()).toBe(true);
    expect(await demoPatientPortalContext()).toEqual({
      clerkUserId: "demo_patient_c01_11111111-2222-3333-4444-555555555555",
    });
  });

  it("is no one as a cabinet persona, off the demo, or without a demo cabinet", async () => {
    jar.set("nm_demo_persona", "owner");
    expect(await demoPatientPortalContext()).toBeNull();
    jar.set("nm_demo_persona", "patient");
    owner.mockResolvedValue(null);
    expect(await demoPatientPortalContext()).toBeNull();
    owner.mockResolvedValue({ key: "staff:user_x", label: "Demo" });
    process.env.DEMO_MODE = "0";
    expect(await demoPatientPortalContext()).toBeNull();
  });

  it("is not a Membru: the cabinet personas stay five", () => {
    expect(DEMO_PERSONAS.map((p) => p.key)).not.toContain(DEMO_PATIENT.key);
  });

  it("opens the portal on the demo", () => {
    expect(DEMO_BLOCKED_PAGES.some((p) => p.startsWith("/portal"))).toBe(false);
  });
});
