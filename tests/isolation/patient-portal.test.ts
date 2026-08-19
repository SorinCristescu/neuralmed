import { createHash, randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import {
  runWithAuditedPatientContext,
  runWithPracticeContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, practices } from "@/lib/db/tier1/schema";

// TASK-059 (CI-blocking, live DB): the patient portal context (0032) —
// first-sign-in binding from VERIFIED identifiers only, own-data reads,
// and the FR-025 verify: another patient's rows are simply invisible.

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

type Seeded = {
  practiceId: string;
  physicianId: string;
  patientA: { id: string; phone: string; visitId: string; prescriptionId: string };
  patientB: { id: string; email: string; visitId: string; prescriptionId: string };
};

async function seed(): Promise<Seeded> {
  const suffix = randomUUID().slice(0, 12);
  const physicianId = randomUUID();
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_portal_${suffix}`,
      name: "Cabinet Portal",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({
      practiceId: practice.id,
      kind: "clinical_note",
      name: "Notă portal test",
      status: "active",
      currentVersion: 1,
    })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({
      templateId: tmpl.id,
      version: 1,
      schema: { title: "N", locale: "ro", fields: [] },
      publishedAt: new Date(),
    })
    .returning({ id: formTemplateVersions.id });

  const ctx: PracticeContext = {
    practiceId: practice.id,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };

  const mkPatient = async (opts: { phone?: string; email?: string }) => {
    const patientId = randomUUID();
    return runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        insert into tier2.patients (id, full_name, phone, email, created_by_practice_id)
        values (${patientId}, 'Pacient Portal', ${opts.phone ?? null},
                ${opts.email ?? null}, ${practice.id})
      `);
      const [visit] = (await tx.execute(sql`
        insert into tier2.visits
          (practice_id, physician_id, patient_id, note_template_version_id,
           status, started_at)
        values (${practice.id}, ${physicianId}, ${patientId}, ${ver.id},
                'confirmed', now())
        returning id
      `)) as unknown as { id: string }[];
      await tx.execute(sql`
        insert into tier2.consents (patient_id, practice_id, kind, granted_at, method)
        values (${patientId}, ${practice.id}, 'audio_recording', now(), 'in_office')
      `);
      const [note] = (await tx.execute(sql`
        insert into tier2.notes
          (visit_id, practice_id, physician_id, patient_id,
           template_version_id, fields, icd10_codes, confirmed_by)
        values (${visit.id}, ${practice.id}, ${physicianId}, ${patientId},
                ${ver.id}, '{}'::jsonb, '{}', ${physicianId})
        returning id
      `)) as unknown as { id: string }[];
      const [rx] = (await tx.execute(sql`
        insert into tier2.prescriptions
          (note_id, practice_id, physician_id, patient_id)
        values (${note.id}, ${practice.id}, ${physicianId}, ${patientId})
        returning id
      `)) as unknown as { id: string }[];
      // W5: the lines are rows. The portal reads them through the
      // prescription_line_select_portal policy (0064).
      await tx.execute(sql`
        insert into tier2.prescription_line
          (prescription_id, practice_id, physician_id, patient_id, line_no,
           commercial_name, dose, frequency, duration_text, duration_days,
           confirmed_by, confirmed_at)
        values (${rx.id}, ${practice.id}, ${physicianId}, ${patientId}, 1,
                'Bisoprolol', '5mg', '1/zi', '30 zile', 30, ${physicianId}, now())
      `);
      return { id: patientId, visitId: visit.id, prescriptionId: rx.id };
    });
  };

  const phoneA = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  const emailB = `portal_${suffix}@example.com`;
  const a = await mkPatient({ phone: phoneA });
  const b = await mkPatient({ email: emailB });
  return {
    practiceId: practice.id,
    physicianId,
    patientA: { ...a, phone: phoneA },
    patientB: { ...b, email: emailB },
  };
}

describe("patient portal own-data context (TASK-059)", () => {
  it("binds on first sign-in via verified phone, reads ONLY own rows", async () => {
    const s = await seed();
    const clerkA = `user_pA_${randomUUID().slice(0, 10)}`;

    const result = await runWithAuditedPatientContext(
      { clerkUserId: clerkA, phoneHash: sha256(s.patientA.phone) },
      { action: "portal.read", resourceTable: "tier2.visits" },
      async (tx, patient) => {
        const visits = (await tx.execute(sql`
          select id, patient_id from tier2.visits
        `)) as unknown as { id: string; patient_id: string }[];
        const rx = (await tx.execute(sql`
          select id from tier2.prescriptions
        `)) as unknown as { id: string }[];
        const consents = (await tx.execute(sql`
          select patient_id from tier2.consents
        `)) as unknown as { patient_id: string }[];
        return { patient, visits, rx, consents };
      },
    );

    expect(result).not.toBeNull();
    expect(result?.patient.id).toBe(s.patientA.id);
    // UNFILTERED selects — RLS alone must reduce to own rows.
    expect(result?.visits.map((v) => v.id)).toEqual([s.patientA.visitId]);
    expect(result?.rx.map((r) => r.id)).toEqual([s.patientA.prescriptionId]);
    expect(result?.consents.every((c) => c.patient_id === s.patientA.id)).toBe(true);

    // Re-entry (already bound): no identifiers needed, same patient.
    const again = await runWithAuditedPatientContext(
      { clerkUserId: clerkA },
      { action: "portal.read" },
      async (_tx, patient) => patient.id,
    );
    expect(again).toBe(s.patientA.id);
  });

  it("binds via verified email; a foreign prescription id resolves to nothing", async () => {
    const s = await seed();
    const clerkB = `user_pB_${randomUUID().slice(0, 10)}`;

    const foreign = await runWithAuditedPatientContext(
      { clerkUserId: clerkB, email: s.patientB.email },
      { action: "portal.read", resourceTable: "tier2.prescriptions" },
      async (tx, patient) => {
        expect(patient.id).toBe(s.patientB.id);
        return (await tx.execute(sql`
          select id from tier2.prescriptions
          where id = ${s.patientA.prescriptionId}
        `)) as unknown as { id: string }[];
      },
    );
    expect(foreign).toEqual([]); // patient A's id → zero rows → the route 404s
  });

  it("unknown verified identifiers bind nothing and read nothing", async () => {
    await seed();
    const result = await runWithAuditedPatientContext(
      {
        clerkUserId: `user_px_${randomUUID().slice(0, 10)}`,
        phoneHash: sha256("+40700000000"),
        email: "nobody@example.com",
      },
      { action: "portal.read" },
      async (_tx, patient) => patient.id,
    );
    expect(result).toBeNull();
  });

  it("a bound clerk id cannot claim a second patient (bind is one-time, self-only)", async () => {
    const s = await seed();
    const clerk = `user_pC_${randomUUID().slice(0, 10)}`;
    // Bind to A by phone.
    const first = await runWithAuditedPatientContext(
      { clerkUserId: clerk, phoneHash: sha256(s.patientA.phone) },
      { action: "portal.read" },
      async (_tx, patient) => patient.id,
    );
    expect(first).toBe(s.patientA.id);
    // Same clerk id presenting B's email: already bound → still A, and B
    // stays unbound (the bind policy only fires for clerk-null rows AND the
    // resolve-by-clerk short-circuits).
    const second = await runWithAuditedPatientContext(
      { clerkUserId: clerk, email: s.patientB.email },
      { action: "portal.read" },
      async (_tx, patient) => patient.id,
    );
    expect(second).toBe(s.patientA.id);
  });
});
