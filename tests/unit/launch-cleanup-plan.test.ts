import { describe, expect, it } from "vitest";

import { applyPlanToSnapshot, planLaunchCleanup, type CleanupSnapshot } from "@/features/patients/launch-cleanup";

// Curățarea la lansare (#16): what the one-off script would change, computed
// from a snapshot of the data. The plan never merges anything.

const A = "11111111-1111-4111-8111-111111111111"; // cabinet A
const B = "22222222-2222-4222-8222-222222222222"; // cabinet B

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const patient = (n: number, over: Partial<CleanupSnapshot["patients"][number]> = {}): CleanupSnapshot["patients"][number] => ({
  id: id(n),
  practiceId: A,
  fullName: `Pacient ${n}`,
  phone: `+40722000${String(n).padStart(3, "0")}`,
  guardianPhone: null,
  dateOfBirth: null,
  cnp: null,
  cnpValid: null,
  createdAt: "2026-01-10T10:00:00.000Z",
  firstSeenAt: null,
  ...over,
});

const empty: CleanupSnapshot = { patients: [], links: [], pairs: [], phones: [] };

// Checksum-valid CNPs (src/lib/cnp.ts).
const VALID_CNP = "1900101800010";
const OTHER_VALID_CNP = "2900101800012";

describe("planLaunchCleanup (#16)", () => {
  it("normalises every stored phone to E.164 and reports what it cannot read", () => {
    const plan = planLaunchCleanup({
      ...empty,
      patients: [
        patient(1, { phone: "0722 123 456", guardianPhone: "0040 744 000 111" }),
        patient(2, { phone: "nu are" }),
        patient(3),
      ],
      links: [1, 2, 3].map((n) => ({ patientId: id(n), practiceId: A })),
      phones: [
        { table: "patient_invitation", id: id(10), phone: "+40 (0)733 555 666", scope: null },
        { table: "user_accounts", id: id(11), phone: "+40722000003", scope: null },
      ],
    });
    expect(plan.phoneFixes).toEqual([
      { table: "patients", id: id(1), from: "0722 123 456", to: "+40722123456" },
      { table: "patients.guardian", id: id(1), from: "0040 744 000 111", to: "+40744000111" },
      { table: "patient_invitation", id: id(10), from: "+40 (0)733 555 666", to: "+40733555666" },
    ]);
    expect(plan.unreadablePhones).toEqual([{ table: "patients", id: id(2), phone: "nu are" }]);
  });

  it("does not rewrite a conversation onto a thread that already holds the number", () => {
    const plan = planLaunchCleanup({
      ...empty,
      phones: [
        { table: "conversations", id: id(20), phone: "+40722123456", scope: `${A}|whatsapp` },
        { table: "conversations", id: id(21), phone: "0722123456", scope: `${A}|whatsapp` },
        { table: "conversations", id: id(22), phone: "0722123456", scope: `${B}|whatsapp` },
      ],
    });
    expect(plan.phoneFixes).toEqual([{ table: "conversations", id: id(22), from: "0722123456", to: "+40722123456" }]);
    expect(plan.phoneCollisions).toEqual([{ table: "conversations", id: id(21), from: "0722123456", to: "+40722123456" }]);
  });

  it("links each patient to the cabinet that registered them, from their first visit or appointment", () => {
    const plan = planLaunchCleanup({
      ...empty,
      patients: [
        patient(1, { firstSeenAt: "2025-03-02T08:00:00.000Z" }),
        patient(2, { practiceId: B }),
        patient(3),
      ],
      links: [{ patientId: id(3), practiceId: A }],
    });
    expect(plan.linksToAdd).toEqual([
      { patientId: id(1), practiceId: A, firstSeenAt: "2025-03-02T08:00:00.000Z" },
      { patientId: id(2), practiceId: B, firstSeenAt: "2026-01-10T10:00:00.000Z" },
    ]);
  });

  it("marks valid CNPs, reports invalid ones and the ones repeated within a cabinet", () => {
    const plan = planLaunchCleanup({
      ...empty,
      patients: [
        patient(1, { cnp: VALID_CNP }),
        patient(2, { cnp: "1234567890123" }),
        patient(3, { cnp: OTHER_VALID_CNP }),
        patient(4, { cnp: OTHER_VALID_CNP, fullName: "Alt nume" }),
        // The same CNP in another cabinet is another patient (ADR 0001).
        patient(5, { practiceId: B, cnp: VALID_CNP }),
        patient(6, { cnp: "1900101800029", cnpValid: true }),
      ],
      links: [1, 2, 3, 4, 6].map((n) => ({ patientId: id(n), practiceId: A })).concat([{ patientId: id(5), practiceId: B }]),
    });
    expect(plan.cnpToMarkValid.sort()).toEqual([id(1), id(5)].sort());
    expect(plan.cnpInvalid).toEqual([{ id: id(2), practiceId: A, cnp: "1234567890123" }]);
    expect(plan.cnpDuplicates).toEqual([{ practiceId: A, cnp: OTHER_VALID_CNP, ids: [id(3), id(4)] }]);
  });

  it("flags Posibil duplicat pairs by the app's rule, never twice and never across cabinets", () => {
    const plan = planLaunchCleanup({
      ...empty,
      patients: [
        patient(1, { fullName: "Maria Popescu", phone: "0722111222" }),
        patient(2, { fullName: "Popescu Maria", phone: "+40722111222" }),
        // A family on one phone: different names, not a pair.
        patient(3, { fullName: "Ion Popescu", phone: "+40722111222" }),
        // Same name and birth date, already rejected (twins): left alone.
        patient(4, { fullName: "Ana Rus", dateOfBirth: "2015-05-05", phone: null }),
        patient(5, { fullName: "Ana Rus", dateOfBirth: "2015-05-05", phone: null }),
        // The same person at another cabinet is not a pair here.
        patient(6, { practiceId: B, fullName: "Maria Popescu", phone: "+40722111222" }),
      ],
      links: [1, 2, 3, 4, 5].map((n) => ({ patientId: id(n), practiceId: A })).concat([{ patientId: id(6), practiceId: B }]),
      pairs: [{ practiceId: A, a: id(4), b: id(5) }],
    });
    expect(plan.pairsToFlag).toEqual([{ practiceId: A, a: id(1), b: id(2), reason: "same-phone" }]);
  });

  it("is idempotent: the plan on the cleaned data is empty", () => {
    const snapshot: CleanupSnapshot = {
      patients: [
        patient(1, { fullName: "Maria Popescu", phone: "0722111222", cnp: VALID_CNP, firstSeenAt: "2025-03-02T08:00:00.000Z" }),
        patient(2, { fullName: "Popescu Maria", phone: "+40722111222", guardianPhone: "0744 000 111" }),
      ],
      links: [],
      pairs: [],
      phones: [{ table: "patient_invitation", id: id(10), phone: "0733555666", scope: null }],
    };
    const plan = planLaunchCleanup(snapshot);
    const after = planLaunchCleanup(applyPlanToSnapshot(snapshot, plan));
    expect(after.phoneFixes).toEqual([]);
    expect(after.linksToAdd).toEqual([]);
    expect(after.cnpToMarkValid).toEqual([]);
    expect(after.pairsToFlag).toEqual([]);
  });
});
