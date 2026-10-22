import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { deletePracticeEverywhere, deletionPreview } from "@/features/platform/server/practiceDeletion";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";

// «Șterge cabinetul» (0104): every row the cabinet owns goes — signed notes
// included, the user's decision — in one transaction; a patient another
// cabinet also holds stays; the other cabinet is untouched; and the signed
// record stays immutable for everything else.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });

const doomed = randomUUID();
const other = randomUUID();
const ownPatient = randomUUID();
const sharedPatient = randomUUID();
const templateVersionId = randomUUID();
let doomedCtx: PracticeContext;
let otherCtx: PracticeContext;

async function seedPractice(id: string, name: string): Promise<PracticeContext> {
  // "test:" ids: no Clerk organization to delete outside the database.
  await db1.execute(sql`
    INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
    VALUES (${id}, ${"test:delete-" + id.slice(0, 8)}, ${name}, 'cardiologie')
  `);
  const [m] = await db1
    .insert(members)
    .values({ practiceId: id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Test" })
    .returning({ id: members.id });
  return { practiceId: id, memberId: m.id, isAdmin: true, clinicalRole: "physician" };
}

async function seedSignedVisit(ctx: PracticeContext, patientId: string): Promise<void> {
  await runWithPracticeContext(ctx, async (tx) => {
    const [visit] = (await tx.execute(sql`
      INSERT INTO tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status)
      VALUES (${ctx.practiceId}, ${ctx.memberId}, ${patientId}, ${templateVersionId}, 'confirmed')
      RETURNING id
    `)) as unknown as { id: string }[];
    await tx.execute(sql`
      INSERT INTO tier2.notes (visit_id, practice_id, physician_id, patient_id, template_version_id, fields, icd10_codes, confirmed_by)
      VALUES (${visit.id}, ${ctx.practiceId}, ${ctx.memberId}, ${patientId}, ${templateVersionId},
              '{"motivul_prezentarii":"Control."}'::jsonb, '{}', ${ctx.memberId})
    `);
    await tx.execute(sql`
      INSERT INTO tier2.conversations (practice_id, patient_phone, channel, messages)
      VALUES (${ctx.practiceId}, ${"+40700" + String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}, 'whatsapp', '[]'::jsonb)
    `);
  });
}

async function rowsFor(practiceId: string): Promise<Record<string, number>> {
  const [r] = await admin<{ f: Record<string, number> }[]>`select tier1.practice_footprint(${practiceId}::uuid) as f`;
  return r.f;
}

describe("Șterge cabinetul — tier1.delete_practice", () => {
  beforeAll(async () => {
    doomedCtx = await seedPractice(doomed, "Cabinet de șters");
    otherCtx = await seedPractice(other, "Cabinet vecin");

    await runWithPracticeContext(doomedCtx, (tx) =>
      tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id, date_of_birth)
        VALUES (${ownPatient}, 'Ana Doar-Aici', ${doomed}, '1980-01-01')
      `),
    );
    await runWithPracticeContext(otherCtx, (tx) =>
      tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id, date_of_birth)
        VALUES (${sharedPatient}, 'Ion Comun', ${other}, '1975-02-02')
      `),
    );
    // The shared patient is seen by both cabinets.
    await admin`
      INSERT INTO tier2.practice_patient (practice_id, patient_id)
      VALUES (${doomed}, ${ownPatient}), (${doomed}, ${sharedPatient}), (${other}, ${sharedPatient})
      ON CONFLICT DO NOTHING
    `;

    await seedSignedVisit(doomedCtx, ownPatient);
    await seedSignedVisit(doomedCtx, sharedPatient);
    await seedSignedVisit(otherCtx, sharedPatient);
  });

  afterAll(async () => {
    await admin.end();
  });

  it("counts what will go, signed notes and the cabinet's own patient included", async () => {
    const preview = await deletionPreview(doomed);
    expect(preview?.name).toBe("Cabinet de șters");
    expect(preview?.clinicalRecords).toBe(2);
    const labels = Object.fromEntries(preview!.lines.map((l) => [l.label, l.count]));
    expect(labels["Note clinice"]).toBe(2);
    expect(labels["Vizite"]).toBe(2);
    expect(labels["Pacienți doar ai acestui cabinet"]).toBe(1);
  });

  it("🔴 deletes every row of the cabinet, signed record included, and nothing of its neighbour", async () => {
    const before = await rowsFor(other);

    const outcome = await deletePracticeEverywhere(doomed);
    expect(outcome.ok).toBe(true);

    // Nothing left in ANY table with a practice_id (found from the catalog).
    expect(await rowsFor(doomed)).toEqual({});
    const [gone] = await admin`select count(*)::int as n from tier1.practices where id = ${doomed}`;
    expect(gone.n).toBe(0);

    // The patient only it held is gone; the shared one stays.
    const patients = await admin<{ id: string }[]>`
      select id from tier2.patients where id in (${ownPatient}, ${sharedPatient})
    `;
    expect(patients.map((p) => p.id)).toEqual([sharedPatient]);

    // The neighbour's rows are exactly as they were. (Its patient count may
    // grow: the patient it shared with the deleted cabinet is now its alone.)
    const withoutPatients = (f: Record<string, number>) =>
      Object.fromEntries(Object.entries(f).filter(([t]) => t !== "tier2.patients"));
    expect(withoutPatients(await rowsFor(other))).toEqual(withoutPatients(before));
    expect((await rowsFor(other))["tier2.patients"]).toBe(1);
  });

  it("🔴 the signed record stays immutable everywhere else", async () => {
    // The admin role, outside delete_practice: refused.
    await expect(admin`delete from tier2.notes where practice_id = ${other}`).rejects.toThrow(/immutable/);
    // The app role, even claiming the purge flag for that cabinet: refused.
    await expect(
      runWithPracticeContext(otherCtx, async (tx) => {
        await tx.execute(sql`select set_config('neuralmed.purge_practice', ${other}, true)`);
        await tx.execute(sql`delete from tier2.notes where practice_id = ${other}`);
      }),
    ).rejects.toThrow();
  });

  it("an unknown cabinet deletes nothing", async () => {
    const outcome = await deletePracticeEverywhere(randomUUID());
    expect(outcome).toEqual({ ok: false, message: "Cabinetul nu mai există." });
  });
});
