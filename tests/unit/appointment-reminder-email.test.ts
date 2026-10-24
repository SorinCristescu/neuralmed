import { describe, expect, it } from "vitest";

import { appointmentReminderEmail } from "@/features/schedule/reminder-email";

// Ticket #73 (spec #65): the one memento a Pacient gets 24 h before a
// Programare. It repeats the day, the time, the Medic, the visit type and the
// address, links to the Programare's page (confirm, cancel), and lists the
// forms only while some are still missing: one e-mail, never two.

const base = {
  practiceName: "Cabinet Cardio Vita",
  patientName: "Maria Popescu",
  startsAt: new Date("2026-10-23T11:00:00Z"),
  physicianName: "Dr. Ana Ionescu",
  visitTypeName: "Consultație cardiologie",
  address: "Str. Lalelelor 4, București",
  practicePhone: "+40 21 300 1000",
  pageUrl: "https://neuralmed.io/programare/11111111-2222-3333-4444-555555555555.abc_DEF-123",
  assetBase: "https://neuralmed.io",
};

const forms = {
  link: "https://neuralmed.io/f/11111111-2222-3333-4444-555555555555.xyz",
  expiresAt: new Date("2026-10-30T10:00:00Z"),
  forms: [{ title: "Consimțământ contact", about: "Cum vă poate contacta cabinetul" }, { title: "Chestionar înainte de consultație" }],
};

describe("appointmentReminderEmail", () => {
  it("puts the day and the time first in the subject, then the cabinet", () => {
    expect(appointmentReminderEmail(base).subject).toBe(
      "Memento: vineri, 23 octombrie, ora 14:00, la Cabinet Cardio Vita",
    );
  });

  it("repeats the day, the time, the Medic, the visit type and the address", () => {
    const m = appointmentReminderEmail(base);
    expect(m.html).toContain("Memento programare");
    expect(m.html).toContain("Bună ziua, Maria Popescu");
    expect(m.html).toContain("Vă reamintim de programarea dumneavoastră la Cabinet Cardio Vita.");
    expect(m.html).toContain("vineri, 23 octombrie 2026");
    expect(m.html).toContain(">14:00<");
    expect(m.html).toContain("Dr. Ana Ionescu");
    expect(m.html).toContain("Consultație cardiologie");
    expect(m.html).toContain("Str. Lalelelor 4, București");
    expect(m.html).toContain("Mesaj trimis prin NeuralMed în numele cabinetului");
    expect(m.text).toContain("Ora: 14:00");
  });

  it("links to the Programare's page, to confirm or cancel, and gives the phone to move it", () => {
    const m = appointmentReminderEmail(base);
    expect(m.html).toContain(`<a href="${base.pageUrl}"`);
    expect(m.html).toContain("Confirmați prezența sau anulați");
    expect(m.text).toContain(`Confirmați prezența sau anulați: ${base.pageUrl}`);
    expect(m.html).toMatch(/ca să o mutați, sunați la cabinet, la <a href="tel:\+40213001000"/);
    expect(m.html).toContain("Acest e-mail este trimis automat, iar un răspuns la el nu este citit.");
  });

  it("without a page link, sends the Pacient to the phone", () => {
    const m = appointmentReminderEmail({ ...base, pageUrl: null });
    expect(m.html).not.toContain("/programare/");
    expect(m.html).not.toContain("Confirmați prezența sau anulați");
    expect(m.text).toContain("Nu mai puteți ajunge? Sunați la cabinet");
  });

  it("says nothing about forms when none is missing", () => {
    const m = appointmentReminderEmail(base);
    expect(m.html).not.toContain("formular");
    expect(m.text).not.toContain("formular");
    expect(m.preheader).toBe("Consultație cardiologie, cu Dr. Ana Ionescu. Vă așteptăm la Cabinet Cardio Vita.");
  });

  it("lists the forms still missing, with their link, in the same e-mail", () => {
    const m = appointmentReminderEmail({ ...base, forms });
    expect(m.preheader).toContain("Mai aveți 2 formulare de completat.");
    expect(m.html).toContain("Mai aveți 2 formulare de completat înainte de consultație.");
    expect(m.html).toContain("Consimțământ contact");
    expect(m.html).toContain("Chestionar înainte de consultație");
    expect(m.html).toContain(`<a href="${forms.link}"`);
    expect(m.html).toContain("valabil până pe 30 octombrie 2026");
    expect(m.text).toContain("01. Consimțământ contact — Cum vă poate contacta cabinetul");
    expect(m.text).toContain(`Completați formularele aici: ${forms.link}`);
    // The Programare's page is still the one action button.
    expect(m.html.match(/display:block;padding:20px 24px/g)).toHaveLength(1);
    const one = appointmentReminderEmail({ ...base, forms: { ...forms, forms: [forms.forms[0]] } });
    expect(one.html).toContain("Mai aveți un formular de completat");
  });

  it("names the forms signed at the cabinet", () => {
    const m = appointmentReminderEmail({ ...base, forms: { ...forms, inOffice: [{ title: "Consimțământ înregistrare audio" }] } });
    expect(m.html).toContain("Consimțământ înregistrare audio se semnează la cabinet");
    expect(m.text).toContain("Consimțământ înregistrare audio se semnează la cabinet");
  });

  it("for a minor, greets the Aparținător and names the child", () => {
    const m = appointmentReminderEmail({ ...base, patientName: "Ion Popescu", forChild: "Ana" });
    expect(m.subject).toBe("Memento pentru Ana: vineri, 23 octombrie, ora 14:00, la Cabinet Cardio Vita");
    expect(m.html).toContain("Bună ziua, Ion Popescu");
    expect(m.html).toContain("Vă reamintim de programarea pentru Ana la Cabinet Cardio Vita.");
    expect(m.html).toContain("Primiți acest e-mail ca aparținător al lui Ana");
  });

  it("uses absolute brand images", () => {
    const m = appointmentReminderEmail(base);
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/wordmark-black@2x.png"');
  });

  it("escapes every value a person typed", () => {
    const m = appointmentReminderEmail({
      ...base,
      practiceName: "Cabinet <b>X</b>",
      patientName: "Maria <script>",
      physicianName: "Dr. A & B",
      visitTypeName: 'Control "rapid"',
      address: "Str. <i>Lalelelor</i>",
      forChild: "Ana<img>",
      forms: { ...forms, forms: [{ title: "Formular <u>1</u>" }] },
    });
    for (const raw of ["<b>X</b>", "<script>", "Dr. A & B", '"rapid"', "<i>Lalelelor</i>", "Ana<img>", "<u>1</u>"]) {
      expect(m.html).not.toContain(raw);
    }
    expect(m.html).toContain("Cabinet &lt;b&gt;X&lt;/b&gt;");
    expect(m.html).toContain("Dr. A &amp; B");
  });
});
