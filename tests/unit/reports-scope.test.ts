import { describe, expect, it } from "vitest";

import { reportsScope } from "@/features/reports/scope";

// Rapoarte (7.11): who opens them and what each one sees. The physician sees
// their own activity; the administrator the whole cabinet, the Recepția AI
// and the cabinet's AI usage. Nobody else opens the page or its data.

const me = "11111111-1111-1111-1111-111111111111";
const other = "22222222-2222-2222-2222-222222222222";

describe("reportsScope", () => {
  it("an administrator sees the whole cabinet and may filter by physician", () => {
    const s = reportsScope({ isAdmin: true, clinicalRole: "none", memberId: me }, { physicianId: other, specialty: "cardiologie" });
    expect(s).toEqual({ physicianId: other, specialty: "cardiologie", reception: true, aiUsage: "cabinet" });
  });

  it("the titular (physician and administrator) sees the whole cabinet too", () => {
    expect(reportsScope({ isAdmin: true, clinicalRole: "physician", memberId: me }, {})).toEqual({
      physicianId: null,
      specialty: null,
      reception: true,
      aiUsage: "cabinet",
    });
  });

  it("a physician sees only their own activity, whatever the request asks", () => {
    const s = reportsScope({ isAdmin: false, clinicalRole: "physician", memberId: me }, { physicianId: other, specialty: "dermatologie" });
    expect(s).toEqual({ physicianId: me, specialty: null, reception: false, aiUsage: "own" });
  });

  it("an assistant, a receptionist or a member without a role gets nothing", () => {
    for (const clinicalRole of ["assistant", "receptionist", "none"] as const) {
      expect(reportsScope({ isAdmin: false, clinicalRole, memberId: me }, {}), clinicalRole).toBeNull();
    }
  });
});
