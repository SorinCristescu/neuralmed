import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";

// The Pacient–Cabinet link grants visibility of the whole Fișă (it is a branch
// of tier2.patient_visible). So a Cabinet may only write a link for a Pacient
// it already sees, or has just registered in the same transaction. Otherwise
// a guessed patient id would be enough to open another Cabinet's Fișă (#5).

const ownerPractice = randomUUID();
const strangerPractice = randomUUID();
const member = randomUUID();

const foreignPatient = randomUUID();
const strangerOwnPatient = randomUUID();

const ctx = (practiceId: string): PracticeContext => ({
  practiceId,
  memberId: member,
  isAdmin: false,
  clinicalRole: "physician",
});

async function canSee(practiceId: string, patientId: string): Promise<boolean> {
  const rows = await runWithPracticeContext(ctx(practiceId), async (tx) =>
    (await tx.execute(sql`
      SELECT id FROM tier2.patients WHERE id = ${patientId}
    `)) as unknown as { id: string }[],
  );
  return rows.length > 0;
}

describe("Legătura Pacient–Cabinet — un identificator ghicit nu dă acces la Fișă (#5)", () => {
  beforeAll(async () => {
    await runWithPracticeContext(ctx(ownerPractice), (tx) =>
      tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id)
        VALUES (${foreignPatient}, 'Pacient Alt Cabinet', ${ownerPractice})
      `),
    );
    // The stranger's own Pacient, registered and linked in one transaction:
    // the "Pacient nou" path, which must keep working.
    await runWithPracticeContext(ctx(strangerPractice), async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id)
        VALUES (${strangerOwnPatient}, 'Pacient Propriu', ${strangerPractice})
      `);
      await tx.execute(sql`
        INSERT INTO tier2.practice_patient (practice_id, patient_id)
        VALUES (${strangerPractice}, ${strangerOwnPatient})
      `);
    });
  });

  it("a Cabinet links the Pacient it has just registered", async () => {
    expect(await canSee(strangerPractice, strangerOwnPatient)).toBe(true);
  });

  it("a Cabinet cannot link another Cabinet's Pacient by guessing the id", async () => {
    await expect(
      runWithPracticeContext(ctx(strangerPractice), (tx) =>
        tx.execute(sql`
          INSERT INTO tier2.practice_patient (practice_id, patient_id)
          VALUES (${strangerPractice}, ${foreignPatient})
        `),
      ),
    ).rejects.toThrow();

    expect(await canSee(strangerPractice, foreignPatient)).toBe(false);
  });

  it("a Cabinet cannot repoint its own link onto another Cabinet's Pacient", async () => {
    await expect(
      runWithPracticeContext(ctx(strangerPractice), (tx) =>
        tx.execute(sql`
          UPDATE tier2.practice_patient SET patient_id = ${foreignPatient}
          WHERE practice_id = ${strangerPractice} AND patient_id = ${strangerOwnPatient}
        `),
      ),
    ).rejects.toThrow();

    expect(await canSee(strangerPractice, foreignPatient)).toBe(false);
    expect(await canSee(strangerPractice, strangerOwnPatient)).toBe(true);
  });

  it("a Cabinet can still pause and reactivate its own link", async () => {
    for (const status of ["transferred", "active"]) {
      await runWithPracticeContext(ctx(strangerPractice), (tx) =>
        tx.execute(sql`
          UPDATE tier2.practice_patient SET status = ${status}
          WHERE practice_id = ${strangerPractice} AND patient_id = ${strangerOwnPatient}
        `),
      );
    }
    expect(await canSee(strangerPractice, strangerOwnPatient)).toBe(true);
  });
});
