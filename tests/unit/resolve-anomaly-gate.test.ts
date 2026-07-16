import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/platform-context", () => ({
  getPlatformContext: vi.fn(),
}));

import { getPlatformContext } from "@/lib/auth/platform-context";
import { resolveMedicinesAnomaly } from "@/features/medicines/server/actions";

const mockCtx = getPlatformContext as unknown as ReturnType<typeof vi.fn>;

describe("resolveMedicinesAnomaly gate", () => {
  beforeEach(() => mockCtx.mockReset());

  it("rejects a non-staff caller", async () => {
    mockCtx.mockResolvedValue(null);
    const r = await resolveMedicinesAnomaly({
      anomalyId: crypto.randomUUID(),
      decision: "reject",
    });
    expect(r.ok).toBe(false);
  });

  it("rejects a non-superAdmin platform staffer", async () => {
    mockCtx.mockResolvedValue({ clerkUserId: "u1", isSuperAdmin: false, platformRole: "sales" });
    const r = await resolveMedicinesAnomaly({
      anomalyId: crypto.randomUUID(),
      decision: "reject",
    });
    expect(r.ok).toBe(false);
  });
});
