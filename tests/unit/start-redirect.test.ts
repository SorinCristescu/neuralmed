import { beforeEach, describe, expect, it, vi } from "vitest";

// /start: where sign-in lands. Platform staff go to the platform, everyone
// else to their cabinet.

const getPlatformContext = vi.fn();
vi.mock("@/lib/auth/platform-context", () => ({ getPlatformContext: () => getPlatformContext() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

const { GET } = await import("@/app/start/route");

describe("/start", () => {
  beforeEach(() => getPlatformContext.mockReset());

  it("sends platform staff to the platform", async () => {
    getPlatformContext.mockResolvedValue({ clerkUserId: "u1", isSuperAdmin: true, platformRole: null });
    await expect(GET()).rejects.toThrow("redirect:/platform/today");
  });

  it("sends everyone else to their cabinet", async () => {
    getPlatformContext.mockResolvedValue(null);
    await expect(GET()).rejects.toThrow("redirect:/dashboard");
  });
});
