import { beforeEach, describe, expect, it, vi } from "vitest";

// /start: where sign-in lands. Platform staff go to the platform, a cabinet's
// members to their cabinet, a patient account (#85) to the portal.

const getPlatformContext = vi.fn();
const auth = vi.fn();
const currentUser = vi.fn();
vi.mock("@/lib/auth/platform-context", () => ({ getPlatformContext: () => getPlatformContext() }));
vi.mock("@clerk/nextjs/server", () => ({ auth: () => auth(), currentUser: () => currentUser() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

const { GET } = await import("@/app/start/route");

describe("/start", () => {
  beforeEach(() => {
    getPlatformContext.mockReset().mockResolvedValue(null);
    auth.mockReset().mockResolvedValue({ orgId: null });
    currentUser.mockReset().mockResolvedValue({ publicMetadata: {}, unsafeMetadata: {} });
  });

  it("sends platform staff to the platform", async () => {
    getPlatformContext.mockResolvedValue({ clerkUserId: "u1", isSuperAdmin: true, platformRole: null });
    await expect(GET()).rejects.toThrow("redirect:/platform/today");
  });

  it("sends a cabinet's member to their cabinet", async () => {
    auth.mockResolvedValue({ orgId: "org_1" });
    await expect(GET()).rejects.toThrow("redirect:/dashboard");
  });

  it("sends a patient account to the portal", async () => {
    currentUser.mockResolvedValue({ publicMetadata: {}, unsafeMetadata: { userType: "patient" } });
    await expect(GET()).rejects.toThrow("redirect:/portal");
  });

  it("sends anyone else to /dashboard, where the cabinet is created", async () => {
    await expect(GET()).rejects.toThrow("redirect:/dashboard");
  });
});
