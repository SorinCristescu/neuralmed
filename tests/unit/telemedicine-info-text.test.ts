import { describe, expect, it } from "vitest";

import { TELECONSULT_INFO_VERSION, teleconsultInfo } from "@/features/telemedicine/info-text";

// The information HG 1133/2022 (Anexa 2, art. 3 and 5) requires before a
// Teleconsultație (#251, Q-A8): NeuralMed's template, filled from the
// cabinet; the admin edits only the contact and the technical support.

const base = { cabinetName: "CardioVita", contact: "0722 000 000, contact@cardiovita.ro", support: "office@neuralmed.io" };

describe("teleconsultInfo", () => {
  it("has the seven sections the law asks for, in order", () => {
    expect(teleconsultInfo(base).map((s) => s.key)).toEqual([
      "medic",
      "contact",
      "tarif",
      "suport",
      "limite",
      "date",
      "desfasurare",
    ]);
  });

  it("fills the cabinet's contact and support", () => {
    const s = Object.fromEntries(teleconsultInfo(base).map((x) => [x.key, x.body]));
    expect(s.contact).toContain("0722 000 000, contact@cardiovita.ro");
    expect(s.suport).toContain("office@neuralmed.io");
    expect(s.date).toContain("CardioVita");
  });

  it("names the doctor and the fee when they are known", () => {
    const s = Object.fromEntries(
      teleconsultInfo({ ...base, doctor: { name: "Dr. Elena Ionescu", qualification: "medic primar cardiologie" }, fee: "250 lei" }).map(
        (x) => [x.key, x.body],
      ),
    );
    expect(s.medic).toBe("Dr. Elena Ionescu, medic primar cardiologie.");
    expect(s.tarif).toContain("250 lei");
  });

  it("uses placeholders in the admin's preview, before a doctor or a fee is chosen", () => {
    const s = Object.fromEntries(teleconsultInfo(base).map((x) => [x.key, x.body]));
    expect(s.medic).toBe("Numele și calificarea medicului ales.");
    expect(s.tarif).toContain("Tariful tipului de teleconsultație ales");
  });

  it("states the limits and that the call is not recorded", () => {
    const s = Object.fromEntries(teleconsultInfo(base).map((x) => [x.key, x.body]));
    expect(s.limite).toMatch(/nu înlocuiește examinarea/);
    expect(s.limite).toMatch(/la cabinet/);
    expect(s.date).toMatch(/nu se înregistrează/);
  });

  it("is versioned, so a consent records which text the patient accepted", () => {
    expect(TELECONSULT_INFO_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
