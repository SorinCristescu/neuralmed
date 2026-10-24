import { describe, expect, it } from "vitest";

import { appointmentCancelledEmail, appointmentMovedEmail } from "@/features/schedule/change-email";

// Ticket #70: the e-mails a Pacient gets when a Programare is moved (the new
// time and the old one) or cancelled. Like the confirmation, a reply is not
// read, so both point at the cabinet's phone; no Date clinice.

const base = {
  practiceName: "Cabinet Cardio Vita",
  patientName: "Maria Popescu",
  physicianName: "Dr. Ana Ionescu",
  visitTypeName: "Consultație cardiologie",
  address: "Str. Lalelelor 4, București",
  practicePhone: "+40 21 300 1000",
  assetBase: "https://neuralmed.io",
};

const moved = {
  ...base,
  startsAt: new Date("2026-10-26T09:30:00Z"),
  previousStartsAt: new Date("2026-10-23T11:00:00Z"),
};

const cancelled = { ...base, startsAt: new Date("2026-10-23T11:00:00Z") };

describe("appointmentMovedEmail", () => {
  it("puts the new day and time first in the subject, then the cabinet", () => {
    expect(appointmentMovedEmail(moved).subject).toBe(
      "Programare mutată: luni, 26 octombrie, ora 11:30, la Cabinet Cardio Vita",
    );
  });

  it("shows the new time with the Medic, the visit type and the address, and the old time apart", () => {
    const m = appointmentMovedEmail(moved);
    expect(m.html).toContain("Bună ziua, Maria Popescu");
    expect(m.html).toContain("Programarea dumneavoastră la Cabinet Cardio Vita a fost mutată.");
    expect(m.html).toContain("luni, 26 octombrie 2026");
    expect(m.html).toContain(">11:30<");
    expect(m.html).toContain("Dr. Ana Ionescu");
    expect(m.html).toContain("Consultație cardiologie");
    expect(m.html).toContain("Str. Lalelelor 4, București");
    expect(m.html).toContain("Ora veche nu mai este valabilă");
    expect(m.html).toContain("vineri, 23 octombrie 2026, ora 14:00");
    expect(m.preheader).toContain("luni, 26 octombrie, ora 11:30");
    expect(m.preheader).toContain("vineri, 23 octombrie, ora 14:00");
  });

  it("says a reply is not read and gives the cabinet's phone", () => {
    const m = appointmentMovedEmail(moved);
    expect(m.html).toContain("Acest e-mail este trimis automat, iar un răspuns la el nu este citit.");
    expect(m.html).toMatch(/<a href="tel:\+40213001000"[^>]*>\+40 21 300 1000<\/a>/);
    const noPhone = appointmentMovedEmail({ ...moved, practicePhone: null });
    expect(noPhone.html).not.toContain("tel:");
    expect(noPhone.html).toContain("anunțați cabinetul");
  });

  it("uses absolute brand image URLs", () => {
    const m = appointmentMovedEmail(moved);
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/wordmark-black@2x.png"');
  });

  it("has a plain-text twin with the new time and the old one", () => {
    const m = appointmentMovedEmail(moved);
    expect(m.text).toContain("Bună ziua, Maria Popescu,");
    expect(m.text).toContain("Ziua: luni, 26 octombrie 2026");
    expect(m.text).toContain("Ora: 11:30");
    expect(m.text).toContain("Medic: Dr. Ana Ionescu");
    expect(m.text).toContain("Tipul vizitei: Consultație cardiologie");
    expect(m.text).toContain("Adresa: Str. Lalelelor 4, București");
    expect(m.text).toContain("Ora veche nu mai este valabilă: vineri, 23 octombrie 2026, ora 14:00");
    expect(m.text).toContain("+40 21 300 1000");
    expect(m.text).toContain("Cu stimă,\nCabinet Cardio Vita");
  });

  it("for a minor, greets the Aparținător and names the child", () => {
    const m = appointmentMovedEmail({ ...moved, patientName: "Elena Pop", forChild: "Andrei" });
    expect(m.subject).toBe("Programare mutată pentru Andrei: luni, 26 octombrie, ora 11:30, la Cabinet Cardio Vita");
    expect(m.html).toContain("Bună ziua, Elena Pop");
    expect(m.html).toContain("Programarea pentru Andrei la Cabinet Cardio Vita a fost mutată.");
    expect(m.text).toContain("ca aparținător al lui Andrei");
  });
});

describe("appointmentCancelledEmail", () => {
  it("puts the cancelled day and time first in the subject, then the cabinet", () => {
    expect(appointmentCancelledEmail(cancelled).subject).toBe(
      "Programare anulată: vineri, 23 octombrie, ora 14:00, la Cabinet Cardio Vita",
    );
  });

  it("says clearly the Programare is cancelled and which one it was", () => {
    const m = appointmentCancelledEmail(cancelled);
    expect(m.html).toContain("Bună ziua, Maria Popescu");
    expect(m.html).toContain("Programarea dumneavoastră la Cabinet Cardio Vita a fost anulată.");
    expect(m.html).toContain("vineri, 23 octombrie 2026");
    expect(m.html).toContain(">14:00<");
    expect(m.html).toContain("Dr. Ana Ionescu");
    expect(m.html).toContain("Consultație cardiologie");
    // Nobody is coming: the address is not the point.
    expect(m.html).not.toContain(">Adresa<");
  });

  it("sends the patient to the phone for a new Programare; a reply is not read", () => {
    const m = appointmentCancelledEmail(cancelled);
    expect(m.html).toContain("Doriți o nouă programare?");
    expect(m.html).toMatch(/<a href="tel:\+40213001000"[^>]*>\+40 21 300 1000<\/a>/);
    expect(m.html).toContain("Acest e-mail este trimis automat, iar un răspuns la el nu este citit.");
    const noPhone = appointmentCancelledEmail({ ...cancelled, practicePhone: null });
    expect(noPhone.html).not.toContain("tel:");
    expect(noPhone.html).toContain("contactați cabinetul");
  });

  it("uses absolute brand image URLs", () => {
    const m = appointmentCancelledEmail(cancelled);
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
  });

  it("has a plain-text twin with the same content", () => {
    const m = appointmentCancelledEmail(cancelled);
    expect(m.text).toContain("Programarea dumneavoastră la Cabinet Cardio Vita a fost anulată.");
    expect(m.text).toContain("Ziua: vineri, 23 octombrie 2026");
    expect(m.text).toContain("Ora: 14:00");
    expect(m.text).toContain("Medic: Dr. Ana Ionescu");
    expect(m.text).toContain("Doriți o nouă programare?");
    expect(m.text).toContain("Cu stimă,\nCabinet Cardio Vita");
    // The Programare is gone: the footer does not say "aveți o programare".
    expect(m.text).toContain("Primiți acest e-mail pentru că programarea dumneavoastră la Cabinet Cardio Vita a fost anulată.");
    expect(m.html).not.toContain("aveți o programare");
  });

  it("for a minor, names the child", () => {
    const m = appointmentCancelledEmail({ ...cancelled, patientName: "Elena Pop", forChild: "Andrei" });
    expect(m.subject).toBe("Programare anulată pentru Andrei: vineri, 23 octombrie, ora 14:00, la Cabinet Cardio Vita");
    expect(m.html).toContain("Programarea pentru Andrei la Cabinet Cardio Vita a fost anulată.");
    expect(m.text).toContain("ca aparținător al lui Andrei, a cărui programare la Cabinet Cardio Vita a fost anulată.");
  });
});

describe("both e-mails escape everything a person typed", () => {
  const hostile = {
    practiceName: `Cabinet <b>"X"</b>`,
    patientName: "<script>alert(1)</script>",
    physicianName: "Dr. <img src=x>",
    visitTypeName: "Consult & control",
    address: "Str. <i>A</i>",
    forChild: "<u>Ion</u>",
  };
  for (const [name, m] of [
    ["moved", appointmentMovedEmail({ ...moved, ...hostile })],
    ["cancelled", appointmentCancelledEmail({ ...cancelled, ...hostile })],
  ] as const) {
    it(name, () => {
      expect(m.html).not.toContain("<script>");
      expect(m.html).not.toContain("<b>");
      expect(m.html).not.toContain("<img src=x>");
      expect(m.html).not.toContain("<i>A</i>");
      expect(m.html).not.toContain("<u>Ion</u>");
      expect(m.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(m.html).toContain("Consult &amp; control");
      expect(m.html).toContain("Cabinet &lt;b&gt;&quot;X&quot;&lt;/b&gt;");
    });
  }
});
