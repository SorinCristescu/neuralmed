import { describe, expect, it } from "vitest";

import { followupInviteEmail } from "@/features/followup/followup-email";

// Ticket #93: the follow-up the Medic scheduled. The e-mail asks how the
// patient feels, names the Medic and the cabinet, leads to the questionnaire
// on one button, says an emergency means 112, and carries no question of the
// form. Nothing a person typed can break the HTML.

const url = "https://neuralmed.io/portal/follow-up/33333333-3333-3333-3333-333333333333";
const base = { practiceName: "Cardio Plus", physicianName: "Dr. Ioana Marin", followupUrl: url, assetBase: "https://neuralmed.io" };

describe("followupInviteEmail", () => {
  it("asks how the patient feels, the cabinet first", () => {
    const m = followupInviteEmail(base);
    expect(m.subject).toBe("Cardio Plus: Cum vă simțiți după consultație?");
    expect(m.text).toContain("Dr. Ioana Marin vă roagă să răspundeți la câteva întrebări scurte despre cum vă simțiți după consultație.");
    expect(m.html).toMatch(new RegExp(`<a href="${url.replace(/[.]/g, "\\.")}"[^>]*>Răspundeți`));
    expect(m.text).toContain(url);
  });

  it("about a child, to the Aparținător", () => {
    const m = followupInviteEmail({ ...base, forChild: "Matei" });
    expect(m.subject).toBe("Cardio Plus: Cum se simte Matei după consultație?");
    expect(m.text).toContain("despre cum se simte Matei după consultație");
  });

  it("says an emergency means 112, and how to sign in, with absolute brand images", () => {
    const m = followupInviteEmail(base);
    expect(m.text).toContain("Pentru o urgență nu așteptați răspunsul: sunați la 112.");
    expect(m.html).toContain("sunați la 112");
    expect(m.html).toContain("Nu aveți nevoie de parolă");
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
  });

  it("escapes what a person typed", () => {
    const m = followupInviteEmail({ ...base, practiceName: "Clinica <b>X</b>", physicianName: "<script>", forChild: "<i>" });
    for (const tag of ["<b>", "<script>", "<i>"]) expect(m.html).not.toContain(tag);
  });
});
