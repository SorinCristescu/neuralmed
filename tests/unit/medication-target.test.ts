import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/session", () => ({ runWithAuditedPracticeContext: vi.fn() }));
vi.mock("@/features/scribe/server/review", () => ({ loadSchema: vi.fn() }));

import { medicationTargetMode } from "@/features/scribe/server/medication-target";

// 7.13 (#179): /medications?visit= offers „Adaugă la pacient” only while the
// visit can still take a medicine.
describe("medicationTargetMode", () => {
  it("adds to the draft under review", () => {
    expect(medicationTargetMode("draft_ready", true)).toBe("review");
  });
  it("saves a pick while the visit is being recorded", () => {
    expect(medicationTargetMode("in_progress", true)).toBe("capture");
  });
  it("is closed everywhere else", () => {
    for (const s of ["ended", "processing", "confirmed", "manual", "aborted"]) {
      expect(medicationTargetMode(s, true)).toBeNull();
    }
    // An open visit without a recording is a manual note: no scribe merge.
    expect(medicationTargetMode("in_progress", false)).toBeNull();
  });
});
