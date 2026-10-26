import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  getPatientAllergies,
  getPatientDiagnoses,
  getPatientDocuments,
  getPatientFormAnswers,
  getPatientMedication,
} from "@/features/assistant/server/tools.clinical";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// Ticket #100 (spec #67, 3.5): the assistant reads the patient's medication,
// allergies (severe first, declared ones marked), diagnoses, documents and
// form answers — for the doctor's own patients, for clinical staff only, and
// without identity data.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_cl_${suffix}`, name: "Cabinet CL", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const mkMember = async (role: "physician" | "receptionist", name: string) => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role, displayName: name })
      .returning({ id: members.id });
    return m.id;
  };
  const doc = await mkMember("physician", "Dr. Clinic");
  const desk = await mkMember("receptionist", "Recepția");
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: practice.id, name: "Consult", specialty: "cardiologie", durationMin: 30, priceCents: 10000 })
    .returning({ id: visitTypes.id });
  const [note] = await db1
    .insert(formTemplates)
    .values({ practiceId: practice.id, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [noteVer] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: note.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });
  const [intake] = await db1
    .insert(formTemplates)
    .values({ practiceId: practice.id, kind: "previsit_intake", name: "Chestionar pre-consultație", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [intakeVer] = await db1
    .insert(formTemplateVersions)
    .values({
      templateId: intake.id,
      version: 1,
      schema: {
        title: "Chestionar pre-consultație",
        locale: "ro",
        fields: [
          { key: "motiv", label: "Motivul vizitei", type: "textarea", required: true },
          { key: "act_numar", label: "Numărul actului", type: "text", required: false, recordTarget: "identity.id_doc_number" },
          { key: "telefon_contact", label: "Telefon", type: "text", required: false },
        ],
      },
      publishedAt: new Date(),
    })
    .returning({ id: formTemplateVersions.id });

  const ctx = (memberId: string, clinicalRole: PracticeContext["clinicalRole"]): PracticeContext => ({
    practiceId: practice.id,
    memberId,
    isAdmin: false,
    clinicalRole,
  });
  const docCtx = ctx(doc, "physician");
  const patientId = randomUUID();
  const startsAt = new Date(Date.now() + 2 * 86_400_000);
  const [appt] = await db1
    .insert(appointments)
    .values({
      practiceId: practice.id,
      physicianId: doc,
      visitTypeId: vt.id,
      patientRef: patientId,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 1_800_000),
      status: "booked",
      channel: "staff",
    })
    .returning({ id: appointments.id });
  await runWithPracticeContext(docCtx, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, date_of_birth, cnp, created_by_practice_id)
      values (${patientId}, 'Elena Clinică CL', '+40722333444', '1960-05-05', '2600505123456', ${practice.id})
    `);
    await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${doc}, ${patientId}, ${noteVer.id}, 'confirmed', now() - interval '10 days')
    `);
    await tx.execute(sql`
      insert into tier2.patient_allergy (patient_id, practice_id, allergen_text, allergen_type, severity, status, source, confirmed_by, confirmed_at)
      values (${patientId}, ${practice.id}, 'Praf de casă', 'environmental', 'mild', 'active', 'patient_declared', null, null),
             (${patientId}, ${practice.id}, 'Penicilină', 'medication', 'anaphylaxis', 'active', 'physician', ${doc}, now())
    `);
    await tx.execute(sql`
      insert into tier2.intake_responses (practice_id, appointment_ref, template_version_id, responses)
      values (${practice.id}, ${appt.id}, ${intakeVer.id},
              ${JSON.stringify({ motiv: "Palpitații de o săptămână", act_numar: "RX123456", telefon_contact: "0722333444" })}::jsonb)
    `);
  });
  return { docCtx, deskCtx: ctx(desk, "receptionist"), patientId };
}

describe("assistant clinical tools (#100)", () => {
  it("lists allergies severe first, a patient's declaration marked unconfirmed", async () => {
    const s = await seed();
    const r = await getPatientAllergies(s.docCtx, { patientId: s.patientId });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.allergies.map((a) => a.allergen)).toEqual(["Penicilină", "Praf de casă"]);
    expect(r.allergies[1]).toMatchObject({ confirmed: false });
  });

  it("answers medication, diagnoses and documents for the doctor's patient", async () => {
    const s = await seed();
    for (const read of [getPatientMedication, getPatientDiagnoses, getPatientDocuments]) {
      expect((await read(s.docCtx, { patientId: s.patientId })).kind).toBe("ok");
    }
  });

  it("reads the form answers without identity fields", async () => {
    const s = await seed();
    const r = await getPatientFormAnswers(s.docCtx, { patientId: s.patientId });
    expect(r.kind).toBe("ok");
    const text = JSON.stringify(r);
    expect(text).toContain("Palpitații de o săptămână");
    expect(text).not.toContain("RX123456");
    expect(text).not.toContain("0722333444");
  });

  it("never carries the phone, the CNP or the birth date", async () => {
    const s = await seed();
    const all = await Promise.all(
      [getPatientMedication, getPatientAllergies, getPatientDiagnoses, getPatientDocuments, getPatientFormAnswers].map((f) =>
        f(s.docCtx, { patientId: s.patientId }),
      ),
    );
    const text = JSON.stringify(all);
    expect(text).not.toContain("+40722333444");
    expect(text).not.toContain("2600505123456");
    expect(text).not.toContain("1960-05-05");
  });

  it("refuses a member without clinical access", async () => {
    const s = await seed();
    for (const read of [getPatientMedication, getPatientAllergies, getPatientDiagnoses, getPatientDocuments, getPatientFormAnswers]) {
      expect((await read(s.deskCtx, { patientId: s.patientId })).kind).toBe("forbidden");
    }
  });

  it("finds nothing in another cabinet", async () => {
    const s = await seed();
    const other = await seed();
    expect((await getPatientAllergies(other.docCtx, { patientId: s.patientId })).kind).toBe("not_found");
  });
});
