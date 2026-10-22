import { beforeEach, describe, expect, it, vi } from "vitest";

// «Șterge cabinetul» server action: superAdmin only, and the server checks the
// typed name against the database — never against what the dialog believed.

const ID = "0b6f8f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

const state = vi.hoisted(() => ({ superAdmin: true }));
const deletion = vi.hoisted(() => ({
  deletionPreview: vi.fn(),
  deletePracticeEverywhere: vi.fn(),
}));
const audit = vi.hoisted(() => ({ logPlatformAction: vi.fn(async (entry: unknown) => void entry) }));

vi.mock("@/features/platform/server/practiceDeletion", () => deletion);
vi.mock("@/lib/db/audit/log", () => audit);
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/platform-context", () => ({
  getPlatformContext: async () => ({ clerkUserId: "user_admin" }),
}));
vi.mock("@/lib/auth/platform-capabilities", () => ({
  platformCaps: () => ({ databases: state.superAdmin }),
}));

import { deletePractice } from "@/features/platform/server/practiceDeletionActions";

describe("deletePractice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.superAdmin = true;
    deletion.deletionPreview.mockResolvedValue({ practiceId: ID, name: "Cabinet Ana" });
    deletion.deletePracticeEverywhere.mockResolvedValue({ ok: true, name: "Cabinet Ana", steps: [] });
  });

  it("🔴 refuses anyone but superAdmin, deleting nothing", async () => {
    state.superAdmin = false;
    const r = await deletePractice({ practiceId: ID, confirmName: "Cabinet Ana" });
    expect(r.ok).toBe(false);
    expect(deletion.deletePracticeEverywhere).not.toHaveBeenCalled();
  });

  it("🔴 refuses a name that is not the cabinet's, deleting nothing", async () => {
    const r = await deletePractice({ practiceId: ID, confirmName: "Alt cabinet" });
    expect(r).toEqual({ ok: false, message: "Numele tastat nu este numele cabinetului." });
    expect(deletion.deletePracticeEverywhere).not.toHaveBeenCalled();
  });

  it("deletes and leaves an audit row with the exact name", async () => {
    const r = await deletePractice({ practiceId: ID, confirmName: "Cabinet Ana" });
    expect(r.ok).toBe(true);
    expect(deletion.deletePracticeEverywhere).toHaveBeenCalledWith(ID);
    expect(audit.logPlatformAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: "practice.delete", resourceId: ID, actorClerkId: "user_admin" }),
    );
  });
});
