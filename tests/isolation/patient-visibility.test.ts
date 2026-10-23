import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";

// tier2.patient_visible() — the single function every tier2 RLS policy calls
// to answer "may this practice see this patient". Migration 0061 added a
// fourth branch (an explicit practice_patient relationship) to the three
// original ones (registrar / visit / consent, 0010:169-192).
//
// ⚠️ WHY THIS FILE EXISTS. The audit flagged widening this function as risk
// C-4/R3: the tempting refactor is to REPLACE the branches with a
// practice_patient membership check, which reads cleaner and silently removes
// visibility from every patient linked only by a visit or a consent. The
// failure mode is not an error; it is a physician opening a chart they saw
// yesterday and finding it empty.
//
// A NOTE ON WHAT CAN BOOTSTRAP VISIBILITY, learned by writing this test wrong
// first. The consent and visit INSERT policies carry an ANTI-CLAIM GUARD —
// they require tier2.patient_visible(patient_id) to already be true. So those
// branches cannot GRANT first visibility; they PRESERVE it. Since 0111 the
// practice_patient INSERT carries the same guard (#5), so a practice can only
// bootstrap visibility by registering the patient. The app can no longer
// link a Cabinet to a patient another Cabinet registered (rows written before
// 0111 may still exist), so this file writes that state with the admin
// connection. The guessed-id attack itself is pinned in
// practice-patient-link.test.ts.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });

const registrarPractice = randomUUID();
const relationshipPractice = randomUUID();
const strangerPractice = randomUUID();
const member = randomUUID();

const byRegistrar = randomUUID();
const byRelationship = randomUUID();

const ctx = (practiceId: string): PracticeContext => ({
  practiceId,
  memberId: member,
  isAdmin: false,
  clinicalRole: "physician",
});

/** Can this practice see this patient? Asked through RLS, not the function. */
async function canSee(practiceId: string, patientId: string): Promise<boolean> {
  const rows = await runWithPracticeContext(ctx(practiceId), async (tx) =>
    (await tx.execute(sql`
      SELECT id FROM tier2.patients WHERE id = ${patientId}
    `)) as unknown as { id: string }[],
  );
  return rows.length > 0;
}

describe("tier2.patient_visible — every branch, pinned independently (0061 / audit C-4)", () => {
  beforeAll(async () => {
    await runWithPracticeContext(ctx(registrarPractice), async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id)
        VALUES (${byRegistrar}, 'Pacient Registrar', ${registrarPractice})
      `);
      // Registered by one practice, related to another — so only the
      // relationship branch can grant the second practice visibility.
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id)
        VALUES (${byRelationship}, 'Pacient Relație', ${registrarPractice})
      `);
    });

    await admin`
      INSERT INTO tier2.practice_patient (practice_id, patient_id)
      VALUES (${relationshipPractice}, ${byRelationship})
    `;
  });

  afterAll(async () => {
    await admin.end();
  });

  it("branch 1 — the registrar sees the patient it created", async () => {
    expect(await canSee(registrarPractice, byRegistrar)).toBe(true);
  });

  it("branch 4 (NEW in 0061) — an explicit relationship grants visibility on its own", async () => {
    // The onboarding case: the practice has taken the patient on but has not
    // yet seen them, so neither the visit nor the consent branch applies — and
    // neither could, since both require prior visibility.
    expect(await canSee(relationshipPractice, byRelationship)).toBe(true);
  });

  it("an inactive relationship does NOT grant visibility", async () => {
    await runWithPracticeContext(ctx(relationshipPractice), async (tx) => {
      await tx.execute(sql`
        UPDATE tier2.practice_patient SET status = 'transferred'
        WHERE practice_id = ${relationshipPractice} AND patient_id = ${byRelationship}
      `);
    });
    expect(await canSee(relationshipPractice, byRelationship)).toBe(false);

    await runWithPracticeContext(ctx(relationshipPractice), async (tx) => {
      await tx.execute(sql`
        UPDATE tier2.practice_patient SET status = 'active'
        WHERE practice_id = ${relationshipPractice} AND patient_id = ${byRelationship}
      `);
    });
    expect(await canSee(relationshipPractice, byRelationship)).toBe(true);
  });

  it("the anti-claim guard still holds: a consent cannot manufacture visibility", async () => {
    // The attack it stops: guess a patient UUID, INSERT a consent for it, and
    // the consent branch of patient_visible would hand over the whole chart.
    // The INSERT policy requires prior visibility, so the guess is refused.
    //
    // The practice_patient branch has the same guard since 0111; see
    // practice-patient-link.test.ts.
    await expect(
      runWithPracticeContext(ctx(strangerPractice), async (tx) => {
        await tx.execute(sql`
          INSERT INTO tier2.consents (patient_id, practice_id, kind, granted_at, method)
          VALUES (${byRegistrar}, ${strangerPractice}, 'audio_recording', NOW(), 'in_office')
        `);
      }),
    ).rejects.toThrow();

    expect(await canSee(strangerPractice, byRegistrar)).toBe(false);
  });

  it("a practice cannot claim a relationship on another practice's behalf", async () => {
    await expect(
      runWithPracticeContext(ctx(strangerPractice), async (tx) => {
        await tx.execute(sql`
          INSERT INTO tier2.practice_patient (practice_id, patient_id)
          VALUES (${relationshipPractice}, ${byRegistrar})
        `);
      }),
    ).rejects.toThrow();
  });

  it("the new branch did not widen visibility to unrelated practices", async () => {
    for (const patient of [byRegistrar, byRelationship]) {
      expect(
        await canSee(strangerPractice, patient),
        `stranger practice must not see ${patient}`,
      ).toBe(false);
    }
  });

  it("visibility is denied outright when the session context is empty", async () => {
    // Fail-closed: NULLIF turns a missing setting into NULL, every comparison
    // is NULL, nothing matches. The 0061 branch must not have introduced a
    // path that treats "no practice" as "any practice".
    const rows = await runWithPracticeContext(
      { practiceId: randomUUID(), memberId: member, isAdmin: false, clinicalRole: "none" },
      async (tx) =>
        (await tx.execute(sql`
          SELECT id FROM tier2.patients WHERE id = ${byRegistrar}
        `)) as unknown as { id: string }[],
    );
    expect(rows).toHaveLength(0);
  });
});
