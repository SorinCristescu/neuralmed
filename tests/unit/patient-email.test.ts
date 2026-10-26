import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/tier1/client", () => ({ db1: {} }));

import { maskEmail } from "@/features/notifications/mask-email";
import { patientEmailErrorLabel } from "@/features/notifications/patient-email-kinds";
import { patientEmailFrom } from "@/features/notifications/server/patient-email";

// Ticket #68: the jurnalul emailurilor never holds an address in clear, and
// every e-mail to a Pacient leaves from „Cabinet X (prin NeuralMed)”.

describe("maskEmail", () => {
  it("keeps enough to spot a typo, not enough to read the address back", () => {
    expect(maskEmail("ioana.popescu@gmail.com")).toBe("io***@g***.com");
    expect(maskEmail("  Ion@Yahoo.RO ")).toBe("i***@y***.ro");
    expect(maskEmail("a@b.ro")).toBe("a***@b***.ro");
    expect(maskEmail("maria@mail.clinica.co.uk")).toBe("ma***@m***.uk");
  });

  it("never echoes something that is not an address", () => {
    expect(maskEmail("not-an-address")).toBe("***");
    expect(maskEmail("@gmail.com")).toBe("***");
    expect(maskEmail("ana@localhost")).toBe("a***@***");
  });
});

describe("patientEmailFrom", () => {
  it("is the Cabinet's name, through NeuralMed, from programari@", () => {
    expect(patientEmailFrom("Cabinet Dr. Popescu")).toBe(
      '"Cabinet Dr. Popescu (prin NeuralMed)" <programari@neuralmed.io>',
    );
  });

  it("quotes what a cabinet typed, so it cannot change the address", () => {
    expect(patientEmailFrom('Clinica "Sf. Maria" <x@evil.ro>\r\nBcc: a@b.ro')).toBe(
      '"Clinica \\"Sf. Maria\\" <x@evil.ro> Bcc: a@b.ro (prin NeuralMed)" <programari@neuralmed.io>',
    );
  });
});

describe("patientEmailErrorLabel", () => {
  it("says why a row did not go, in Romanian", () => {
    expect(patientEmailErrorLabel(null)).toBeNull();
    expect(patientEmailErrorLabel("no_key")).toBe("Lipsește cheia Resend");
    expect(patientEmailErrorLabel("http_422")).toBe("Resend a refuzat (HTTP 422)");
    expect(patientEmailErrorLabel("network")).toBe("Resend nu a răspuns");
    expect(patientEmailErrorLabel("demo_address")).toBe("Adresă de test, nu se trimite din demo");
    expect(patientEmailErrorLabel("demo_cap")).toBe("Limita zilnică de emailuri a demo-ului");
  });
});
