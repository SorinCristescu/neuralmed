import { describe, expect, it } from "vitest";

import { portalWelcomeEmail } from "@/features/portal/welcome-email";

// Ticket #83: the welcome a new Cont de pacient receives. It names the cabinet
// and the Pacient, says what the portal holds and how to sign in, puts the
// portal on one button, and nothing a person typed can break the HTML.

const base = {
  practiceName: "Cardio Plus",
  patientName: "Matei Popescu",
  email: "ana.popescu@example.com",
  portalUrl: "https://neuralmed.io/portal",
  assetBase: "https://neuralmed.io",
};

describe("portalWelcomeEmail", () => {
  it("names the cabinet first and the Pacient in the opening", () => {
    const m = portalWelcomeEmail(base);
    expect(m.subject).toBe("Cardio Plus: contul dumneavoastră în portalul pacientului");
    expect(m.html).toContain("Bun venit în portalul pacientului");
    expect(m.html).toContain(">Cardio Plus</strong>");
    expect(m.html).toContain(">Matei Popescu</strong>");
    expect(m.text).toContain("pentru Matei Popescu");
  });

  it("says what is in the portal today and how to sign in, without a password", () => {
    const m = portalWelcomeEmail(base);
    for (const word of ["Programările", "Fișa", "Declarațiile"]) expect(m.html).toContain(word);
    expect(m.html).toContain("Nu aveți nevoie de parolă");
    expect(m.text).toContain("Nu aveți nevoie de parolă");
  });

  it("puts the portal on the button, with absolute brand images", () => {
    const m = portalWelcomeEmail(base);
    expect(m.html).toMatch(/<a href="https:\/\/neuralmed\.io\/portal"[^>]*>Intrați în portal/);
    expect(m.text).toContain("https://neuralmed.io/portal");
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/wordmark-black@2x.png"');
  });

  it("escapes the names a person typed", () => {
    const m = portalWelcomeEmail({ ...base, practiceName: 'Cab <b>"X"</b>', patientName: "Ion <script>alert(1)</script>" });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<b>");
    expect(m.html).toContain("Ion &lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
