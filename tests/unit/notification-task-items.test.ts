import { describe, expect, it } from "vitest";

import { taskDetail, taskHref } from "@/features/notifications/task-items";

// Notificări rows built from tasks. «Lipsește emailul» (ticket #76) says
// whose email is missing and opens that Pacient's Fișă.

describe("taskHref", () => {
  it("«Lipsește emailul» opens the Pacient's Fișă", () => {
    expect(taskHref("missing_email", { patientId: "p-1" })).toBe("/patients/p-1");
  });

  it("«Email greșit la pacient» (ticket #83) opens the Fișă whose email to correct", () => {
    expect(taskHref("portal_link", { patientId: "p-1" })).toBe("/patients/p-1");
    // A failed link names several records: it stays on Notificări.
    expect(taskHref("portal_link", {})).toBeNull();
  });

  it("other tasks keep their type's page", () => {
    expect(taskHref("red_flag_response", { patientId: "p-1" })).toBeNull();
    expect(taskHref("missing_email", {})).toBeNull();
  });
});

describe("taskDetail", () => {
  it("«Lipsește emailul» names the Pacient, the Programare and the phone to call", () => {
    expect(
      taskDetail("missing_email", {
        patientName: "Radu Pavel",
        startsAtLocal: "joi, 29 octombrie la 10:00",
        reason: "Recepția AI nu a putut lua adresa de email la telefon",
        patientPhone: "+40712345678",
      }),
    ).toBe(
      "Radu Pavel · programat joi, 29 octombrie la 10:00 · Recepția AI nu a putut lua adresa de email la telefon · +40712345678",
    );
  });

  it("an address dictated on the phone is shown as not yet confirmed", () => {
    expect(
      taskDetail("missing_email", {
        patientName: "Elena Dobre",
        dictatedEmail: "elena.dobre@exemplu.ro",
        reason: "Adresa dictată la telefon nu e confirmată: confirmați-o cu pacientul",
        patientPhone: "+40712345678",
      }),
    ).toBe(
      "Elena Dobre · email dictat la telefon, neconfirmat: elena.dobre@exemplu.ro · Adresa dictată la telefon nu e confirmată: confirmați-o cu pacientul · +40712345678",
    );
    expect(taskDetail("portal_link", { reason: "r", dictatedEmail: "x@y.ro" })).toBe("r");
  });

  it("a portal link names the records on the contact; other sources do not show details", () => {
    expect(taskDetail("portal_link", { reason: "r", details: "Pe acest contact: A" })).toBe("r · Pe acest contact: A");
    expect(taskDetail("reception_handoff", { reason: "r", details: "d", patientName: "X" })).toBe("r");
  });
});
