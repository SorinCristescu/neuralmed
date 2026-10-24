import { describe, expect, it } from "vitest";

import { appointmentConfirmationEmail } from "@/features/schedule/confirmation-email";

// Ticket #69: the e-mail a Pacient gets when a Programare is made, from any
// Canal but «direct». It says the day, the time, the Medic, the visit type and
// where the Cabinet is; a reply to it is not read, so it points at the phone.

const base = {
  practiceName: "Cabinet Cardio Vita",
  patientName: "Maria Popescu",
  startsAt: new Date("2026-10-23T11:00:00Z"),
  physicianName: "Dr. Ana Ionescu",
  visitTypeName: "Consultație cardiologie",
  address: "Str. Lalelelor 4, București",
  practicePhone: "+40 21 300 1000",
  assetBase: "https://neuralmed.io",
};

describe("appointmentConfirmationEmail", () => {
  it("puts the day and the time first in the subject, then the cabinet", () => {
    expect(appointmentConfirmationEmail(base).subject).toBe(
      "Programare confirmată: vineri, 23 octombrie, ora 14:00, la Cabinet Cardio Vita",
    );
  });

  it("shows the day, the time, the Medic, the visit type and the address", () => {
    const m = appointmentConfirmationEmail(base);
    expect(m.html).toContain("Bună ziua, Maria Popescu");
    expect(m.html).toContain("Programarea dumneavoastră la Cabinet Cardio Vita este confirmată.");
    expect(m.html).toContain("vineri, 23 octombrie 2026");
    expect(m.html).toContain(">14:00<");
    expect(m.html).toContain("Dr. Ana Ionescu");
    expect(m.html).toContain("Consultație cardiologie");
    expect(m.html).toContain("Str. Lalelelor 4, București");
    expect(m.html).toContain("Cu stimă,<br>");
    expect(m.html).toContain("Mesaj trimis prin NeuralMed în numele cabinetului");
  });

  it("says a reply is not read and gives the cabinet's phone", () => {
    const m = appointmentConfirmationEmail(base);
    expect(m.html).toContain("Acest e-mail este trimis automat, iar un răspuns la el nu este citit.");
    expect(m.html).toMatch(/<a href="tel:\+40213001000"[^>]*>\+40 21 300 1000<\/a>/);
    const noPhone = appointmentConfirmationEmail({ ...base, practicePhone: null });
    expect(noPhone.html).not.toContain("tel:");
    expect(noPhone.html).toContain("anunțați cabinetul");
  });

  it("links to the Programare's page, to confirm, move or cancel (tickets #71, #72)", () => {
    const url = "https://neuralmed.io/programare/11111111-2222-3333-4444-555555555555.abc_DEF-123";
    const m = appointmentConfirmationEmail({ ...base, pageUrl: url });
    expect(m.html).toContain(`<a href="${url}"`);
    expect(m.html).toContain("Confirmați, mutați sau anulați");
    expect(m.html).toContain("Nu mai puteți ajunge? Mutați sau anulați programarea din butonul de mai sus.");
    expect(m.text).toContain(`Confirmați, mutați sau anulați: ${url}`);
    expect(m.text).toContain("Nu mai puteți ajunge? Mutați sau anulați programarea din linkul de mai sus.");
    // The phone stays, for a question; moving no longer needs a call.
    expect(m.html).toMatch(/Pentru o întrebare, sunați la cabinet, la <a href="tel:\+40213001000"/);
    expect(m.html).not.toContain("ca să o mutați, sunați");
  });

  it("without a page link, sends the Pacient to the phone as before", () => {
    const m = appointmentConfirmationEmail(base);
    expect(m.html).not.toContain("/programare/");
    expect(m.html).not.toContain("Confirmați, mutați sau anulați");
    expect(m.text).toContain("Nu mai puteți ajunge? Sunați la cabinet");
  });

  it("leaves the address row out when the cabinet has none", () => {
    const m = appointmentConfirmationEmail({ ...base, address: null });
    expect(m.html).not.toContain(">Adresa<");
    expect(m.text).not.toContain("Adresa:");
  });

  it("uses absolute brand image URLs", () => {
    const m = appointmentConfirmationEmail(base);
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/wordmark-black@2x.png"');
  });

  it("has a plain-text twin with the same content", () => {
    const m = appointmentConfirmationEmail(base);
    expect(m.text).toContain("Bună ziua, Maria Popescu,");
    expect(m.text).toContain("Ziua: vineri, 23 octombrie 2026");
    expect(m.text).toContain("Ora: 14:00");
    expect(m.text).toContain("Medic: Dr. Ana Ionescu");
    expect(m.text).toContain("Tipul vizitei: Consultație cardiologie");
    expect(m.text).toContain("Adresa: Str. Lalelelor 4, București");
    expect(m.text).toContain("+40 21 300 1000");
    expect(m.text).toContain("Cu stimă,\nCabinet Cardio Vita");
  });

  it("for a minor, greets the Aparținător and names the child", () => {
    const m = appointmentConfirmationEmail({ ...base, patientName: "Elena Pop", forChild: "Andrei" });
    expect(m.subject).toBe(
      "Programare confirmată pentru Andrei: vineri, 23 octombrie, ora 14:00, la Cabinet Cardio Vita",
    );
    expect(m.html).toContain("Bună ziua, Elena Pop");
    expect(m.html).toContain("Programarea pentru Andrei la Cabinet Cardio Vita este confirmată.");
    expect(m.text).toContain("ca aparținător al lui Andrei");
  });

  it("works without a name", () => {
    const m = appointmentConfirmationEmail({ ...base, patientName: null });
    expect(m.html).toContain(">Bună ziua<");
    expect(m.text.startsWith("Bună ziua,\n")).toBe(true);
  });

  it("escapes everything a person typed", () => {
    const m = appointmentConfirmationEmail({
      ...base,
      practiceName: `Cabinet <b>"X"</b>`,
      patientName: "<script>alert(1)</script>",
      physicianName: "Dr. <img src=x>",
      visitTypeName: "Consult & control",
      address: "Str. <i>A</i>",
      forChild: "<u>Ion</u>",
    });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<b>");
    expect(m.html).not.toContain("<img src=x>");
    expect(m.html).not.toContain("<i>A</i>");
    expect(m.html).not.toContain("<u>Ion</u>");
    expect(m.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(m.html).toContain("Consult &amp; control");
    expect(m.html).toContain("Cabinet &lt;b&gt;&quot;X&quot;&lt;/b&gt;");
  });
});
