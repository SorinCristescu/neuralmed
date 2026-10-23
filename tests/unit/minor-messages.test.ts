import { describe, expect, it } from "vitest";

import { labAvailabilityBody } from "@/features/notifications/labMessage";
import { formInvitationEmail } from "@/features/onboarding/email";
import { messageSubject } from "@/features/patients/messageSubject";
import { bookingConfirmationBody, reminderBody } from "@/features/reception/server/messages";

// Minori și Aparținător (spec #1, D10): a message about a minor goes to the
// Aparținător, names the child, and never speaks to the child as «dumneavoastră».

const now = new Date("2026-10-23T12:00:00Z");
const andrei = {
  firstName: "Andrei",
  fullName: "Andrei Pop",
  dateOfBirth: "2016-04-02",
  guardian: { name: "Elena Pop", relation: "mamă", phone: "+40723111222" },
};

describe("messageSubject", () => {
  it("a minor: the child's first name and the Aparținător's name", () => {
    expect(messageSubject(andrei, now)).toEqual({ child: "Andrei", guardianName: "Elena Pop" });
  });
  it("a minor by birth date alone, with no Aparținător recorded yet", () => {
    expect(messageSubject({ ...andrei, guardian: null }, now)).toEqual({ child: "Andrei", guardianName: null });
  });
  it("a ward with an Aparținător, of any age", () => {
    expect(messageSubject({ ...andrei, dateOfBirth: "1950-01-01" }, now)).toEqual({ child: "Andrei", guardianName: "Elena Pop" });
  });
  it("an adult: nothing changes", () => {
    expect(messageSubject({ ...andrei, dateOfBirth: "1980-01-01", guardian: null }, now)).toBeNull();
  });
});

const appt = {
  visitTypeName: "Consultație pediatrie",
  physicianName: "Dr. Ionescu",
  startsAt: new Date("2026-10-26T09:00:00Z"),
  practiceName: "Cabinet Pediatrie",
};

describe("the texts name the child", () => {
  it("booking confirmation", () => {
    expect(bookingConfirmationBody({ ...appt, forChild: "Andrei" })).toMatch(/^Programarea pentru Andrei a fost confirmată:/);
    expect(bookingConfirmationBody(appt)).toMatch(/^Programarea dumneavoastră a fost confirmată:/);
  });

  it("reminders, the day before and on the day", () => {
    expect(reminderBody("t24", { ...appt, forChild: "Andrei" })).toMatch(/^Vă reamintim programarea pentru Andrei de la Cabinet Pediatrie:/);
    expect(reminderBody("t2", { ...appt, forChild: "Andrei" })).toMatch(/^Programarea pentru Andrei la Cabinet Pediatrie este astăzi:/);
    expect(reminderBody("t2", appt)).not.toContain("pentru");
  });

  it("lab results", () => {
    expect(labAvailabilityBody("Cabinet Pediatrie", "Andrei")).toContain("rezultatele analizelor pentru Andrei au fost înregistrate");
    expect(labAvailabilityBody("Cabinet Pediatrie")).toContain("rezultatele analizelor dumneavoastră");
  });

  it("the forms e-mail greets the Aparținător and names the child", () => {
    const email = formInvitationEmail({
      practiceName: "Cabinet Pediatrie",
      patientName: "Elena Pop",
      forChild: "Andrei",
      forms: [{ title: "Chestionar" }],
      link: "https://x/f/abc",
      expiresAt: new Date("2026-11-01T00:00:00Z"),
    });
    expect(email.text).toMatch(/^Bună ziua, Elena Pop,/);
    expect(email.text).toContain("pentru Andrei");
    expect(email.subject).toContain("pentru Andrei");
  });
});
