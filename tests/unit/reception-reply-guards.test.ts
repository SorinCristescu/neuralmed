import { describe, expect, it } from "vitest";

import { replyProblem } from "@/features/reception/replyGuards";

const none = { calledTools: new Set<string>(), hasPending: false };

describe("replyProblem", () => {
  it("stops free times or days announced without asking the calendar (live call)", () => {
    expect(replyProblem("Joi avem disponibilitate. V-ar conveni joi, 23 octombrie?", none)?.guard).toBe(
      "availability_without_check",
    );
    expect(replyProblem("Marți după-amiază avem liber la 14 și 30, la 15 și 30, sau la 16.", none)?.guard).toBe(
      "availability_without_check",
    );
    expect(replyProblem("Ora 16 și 30 nu este disponibilă.", none)?.guard).toBe("availability_without_check");
  });

  it("lets them through once check_availability ran in the turn", () => {
    const checked = { calledTools: new Set(["check_availability"]), hasPending: false };
    expect(replyProblem("Joi după-amiază avem liber la 14 și la 15.", checked)).toBeNull();
  });

  it("stops a home-made read-back, allows the staged one", () => {
    const own = "Vă citesc confirmarea: consultație, joi la 14, la Dr. Marin. Confirmați?";
    expect(replyProblem(own, none)?.guard).toBe("readback_without_stage");
    expect(replyProblem(own, { calledTools: new Set(["stage_booking"]), hasPending: false })).toBeNull();
    expect(replyProblem(own, { calledTools: new Set(), hasPending: true })).toBeNull();
  });

  it("ignores ordinary replies", () => {
    expect(replyProblem("La ce specialitate doriți să vă programați?", none)).toBeNull();
    expect(replyProblem("Am notat adresa. Este corect?", none)).toBeNull();
    expect(replyProblem("Liberty", none)).toBeNull();
  });
});
