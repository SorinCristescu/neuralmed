import { describe, expect, it } from "vitest";

import { teleconsultConfirmationEmail, teleconsultNotHeldEmail, teleconsultReminderEmail } from "@/features/telemedicine/emails";

// The Teleconsultație's e-mails (#252): the confirmation with the HG 1133
// information, and the memento 10 minutes before. No Date clinice, every
// typed value escaped, absolute brand images.

const startsAt = new Date("2026-11-06T07:40:00Z"); // 09:40 in Bucharest

const confirmation = (over: Partial<Parameters<typeof teleconsultConfirmationEmail>[0]> = {}) =>
  teleconsultConfirmationEmail({
    practiceName: "CardioVita",
    patientName: "Ana Dumitrescu",
    startsAt,
    physicianName: "Dr. Elena Ionescu",
    physicianQualification: "medic primar cardiologie",
    visitTypeName: "Consultație video cardiologie",
    fee: "250 lei",
    contact: "0722 000 000",
    support: "office@neuralmed.io",
    practicePhone: "0722 000 000",
    portalUrl: "https://neuralmed.io/portal/programari/abc",
    needsConsent: false,
    assetBase: "https://neuralmed.io",
    ...over,
  });

describe("teleconsultConfirmationEmail", () => {
  it("names the day, the hour and the doctor in the subject", () => {
    expect(confirmation().subject).toBe("Teleconsultație confirmată: vineri, 6 noiembrie, ora 09:40, cu Dr. Elena Ionescu");
    expect(confirmation({ forChild: "Matei" }).subject).toContain("pentru Matei");
  });

  it("carries the HG 1133 information, filled for this teleconsultation", () => {
    const { text, html } = confirmation();
    expect(text).toContain("Medicul: Dr. Elena Ionescu, medic primar cardiologie.");
    expect(text).toContain("Tariful și plata: 250 lei");
    expect(text).toContain("Suport tehnic: office@neuralmed.io");
    expect(text).toMatch(/nu înlocuiește examinarea fizică/);
    expect(html).toContain("Înainte de teleconsultație");
    expect(html).toContain("Limitele teleconsultației");
  });

  it("sends the patient to the portal; asks for the consent when the cabinet booked it", () => {
    expect(confirmation().html).toContain('href="https://neuralmed.io/portal/programari/abc"');
    expect(confirmation().html).toContain("Deschideți în portal");
    const booked = confirmation({ needsConsent: true });
    expect(booked.html).toContain("Citiți și acceptați în portal");
    expect(booked.text).toContain("fără acord, nu puteți intra în apel");
    expect(booked.preheader).toBe("Înainte de apel, citiți și acceptați informațiile în portal.");
  });

  it("uses absolute brand images", () => {
    expect(confirmation().html).toMatch(/src="https:\/\/neuralmed\.io\/assets\/email\//);
  });

  it("escapes every value a person typed", () => {
    const { html } = confirmation({
      practiceName: "<b>Cab</b>",
      patientName: "<script>x</script>",
      physicianName: "Dr. <i>X</i>",
      visitTypeName: "Video & <u>",
      contact: "<a href=x>",
      support: "<img>",
    });
    expect(html).not.toMatch(/<script>|<b>Cab|<i>X|<u>|<a href=x>|<img>/);
    expect(html).toContain("&lt;b&gt;Cab&lt;/b&gt;");
  });

  it("holds no clinical data: only the visit type's name, the time and the doctor", () => {
    expect(confirmation().text).not.toMatch(/diagnostic|simptom/i);
  });
});

describe("teleconsultReminderEmail", () => {
  const reminder = teleconsultReminderEmail({
    practiceName: "CardioVita",
    patientName: "Ana Dumitrescu",
    startsAt,
    physicianName: "Dr. Elena Ionescu",
    joinUrl: "https://neuralmed.io/portal/teleconsultatie/abc",
    assetBase: "https://neuralmed.io",
  });

  it("says when it starts and gives the way in", () => {
    expect(reminder.subject).toBe("Teleconsultația începe la 09:40, cu Dr. Elena Ionescu");
    expect(reminder.html).toContain('href="https://neuralmed.io/portal/teleconsultatie/abc"');
    expect(reminder.html).toContain("Intră în teleconsultație");
    expect(reminder.text).toContain("Țineți actul de identitate la îndemână.");
  });

  it("escapes and uses absolute images", () => {
    const r = teleconsultReminderEmail({
      practiceName: "<b>C</b>",
      startsAt,
      physicianName: "<i>D</i>",
      joinUrl: "https://neuralmed.io/x",
      assetBase: "https://neuralmed.io",
    });
    expect(r.html).not.toMatch(/<b>C<|<i>D</);
    expect(r.html).toMatch(/src="https:\/\/neuralmed\.io\/assets\/email\//);
  });
});

describe("teleconsultNotHeldEmail (#256)", () => {
  const base = {
    practiceName: "CardioVita <Iași>",
    patientName: "Ana Dumitrescu",
    startsAt: new Date("2026-11-06T07:40:00Z"),
    physicianName: "Dr. Elena Ionescu",
    contact: "0722 000 000",
    bookUrl: "https://neuralmed.io/portal/programari/noua",
    assetBase: "https://neuralmed.io",
  };

  it("technical: says it could not be held, and the way to a new hour", () => {
    const m = teleconsultNotHeldEmail({ ...base, outcome: "technical" });
    expect(m.subject).toBe("Teleconsultația de vineri, 6 noiembrie nu s-a putut ține");
    expect(m.text).toContain("nu s-a putut ține din motive tehnice");
    expect(m.html).toContain('href="https://neuralmed.io/portal/programari/noua"');
    expect(m.html).toContain("CardioVita &lt;Iași&gt;");
    expect(m.html).not.toContain("CardioVita <Iași>");
    expect(m.html).toContain("https://neuralmed.io/assets/email/");
  });

  it("doctor absent: apologises in the cabinet's name", () => {
    const m = teleconsultNotHeldEmail({ ...base, outcome: "doctor_absent" });
    expect(m.subject).toBe("Teleconsultația de vineri, 6 noiembrie nu a avut loc");
    expect(m.text).toContain("medicul nu a putut intra în apel");
  });

  it("patient absent: tells the patient the hour was missed, for a child too", () => {
    const m = teleconsultNotHeldEmail({ ...base, outcome: "patient_absent", forChild: "Matei" });
    expect(m.subject).toBe("Teleconsultația de vineri, 6 noiembrie a fost ratată");
    expect(m.text).toContain("pentru Matei");
    expect(m.text).toContain("nimeni nu a intrat în apel");
  });
});
