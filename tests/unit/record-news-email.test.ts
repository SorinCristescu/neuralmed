import { describe, expect, it } from "vitest";

import { recordNewsEmail } from "@/features/portal/record-news-email";

// Ticket #91: a document issued or lab results confirmed. The e-mail names the
// cabinet, says only that something new is in the Fișa, leads there on one
// button, says how to sign in, and that it cannot be turned off. Nothing a
// person typed can break the HTML.

const url = "https://neuralmed.io/portal/persoana/22222222-2222-2222-2222-222222222222?parte=fisa";
const base = { practiceName: "Cardio Plus", recordUrl: url, assetBase: "https://neuralmed.io" };

describe("recordNewsEmail", () => {
  it("a document: the cabinet first, «un document nou», nothing more", () => {
    const m = recordNewsEmail({ ...base, kind: "document" });
    expect(m.subject).toBe("Cardio Plus: un document nou în portal");
    expect(m.text).toContain("Cardio Plus a pus în portal un document nou, pentru dumneavoastră. Îl găsiți în fișa din portalul pacientului.");
    expect(m.html).toContain("Aveți un document nou");
    expect(m.html).toMatch(/>Deschideți fișa/);
  });

  it("lab results: confirmed by the Medic, no value", () => {
    const m = recordNewsEmail({ ...base, kind: "lab" });
    expect(m.subject).toBe("Cardio Plus: rezultate noi de analize în portal");
    expect(m.text).toContain("rezultate noi de analize, confirmate de medic, pentru dumneavoastră. Le găsiți");
    expect(m.preheader.startsWith("Le găsiți")).toBe(true);
    expect(m.html).toMatch(/>Vedeți rezultatele/);
  });

  it("a Notă de la medic (#92): says there is one, not what it says", () => {
    const m = recordNewsEmail({ ...base, kind: "note" });
    expect(m.subject).toBe("Cardio Plus: o notă nouă de la medic");
    expect(m.text).toContain("Cardio Plus a pus în portal o notă de la medic, pentru dumneavoastră. O găsiți în fișa din portalul pacientului.");
    expect(m.html).toContain("Aveți o notă de la medic");
    expect(m.html).toMatch(/>Citiți nota/);
  });

  it("names the child when it goes to the Aparținător", () => {
    const m = recordNewsEmail({ ...base, kind: "document", forChild: "Matei" });
    expect(m.text).toContain("un document nou, pentru Matei.");
  });

  it("leads to the Fișa with absolute brand images, says how to sign in and that it cannot be turned off", () => {
    const m = recordNewsEmail({ ...base, kind: "lab" });
    expect(m.html).toContain(`href="${url.replace("&", "&amp;")}"`);
    expect(m.text).toContain(url);
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
    expect(m.html).toContain("Nu aveți nevoie de parolă");
    expect(m.text).toContain("Emailurile despre documente noi nu se pot opri.");
  });

  it("escapes what a person typed", () => {
    const m = recordNewsEmail({ ...base, kind: "document", practiceName: "Clinica <b>X</b>", forChild: "<script>" });
    expect(m.html).not.toContain("<b>");
    expect(m.html).not.toContain("<script>");
  });
});
