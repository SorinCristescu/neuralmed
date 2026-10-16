import "server-only";

import { sql } from "drizzle-orm";

import { readPrescriptionLines } from "@/features/scribe/server/prescription-lines";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";

// ⚠️ The Phase 9 PHI amendment, in one place (TASK-101; decision doc:
// docs/decisions/assistant-phi-and-persona.md). This is the ONLY sanctioned
// producer of `source: "authorizedPhysicianContext"` — un-redacted clinical
// data for the TREATING PHYSICIAN'S OWN patient:
//   1. Treating-physician assertion: the patient must have a visit with THIS
//      physician (re-checked in code; tier2 RLS scopes underneath anyway).
//   2. Per-read audit: the audited session context writes the
//      audit.access_log row BEFORE any PHI is read (fail-closed).
//   3. Raw tier2 is returned tagged with the flag — ai/client.ts accepts it
//      and nothing else raw ('tier2_raw' still throws everywhere).
// Rollout: this path ships DARK for real practices until the DPIA counsel
// checklist completes (decision doc §4).

export type ClinicalVisit = {
  visitId: string;
  date: string; // ISO
  status: string;
  noteFields: Record<string, unknown> | null; // confirmed note, raw
  summary: string | null; // plain-language summary if generated
};

export type ClinicalContext = {
  source: "authorizedPhysicianContext";
  patient: {
    id: string;
    fullName: string;
    phone: string | null;
    dateOfBirth: string | null;
  };
  visits: ClinicalVisit[];
  prescriptions: {
    date: string;
    lines: { drug: string; dose: string | null; frequency: string | null; duration: string | null }[];
  }[];
};

// Physician-only, own-patient-only. Returns null when the caller is not the
// treating physician for this patient (or the patient doesn't exist) —
// callers surface "nu am găsit pacientul", never a distinction an attacker
// can mine.
export async function assistantClinicalContext(
  ctx: PracticeContext,
  patientRef: string,
  opts: { visitLimit?: number } = {},
): Promise<ClinicalContext | null> {
  if (ctx.clinicalRole !== "physician" || !ctx.memberId) return null;
  const limit = Math.min(Math.max(opts.visitLimit ?? 5, 1), 20);

  const data = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "assistant_context.read",
      resourceTable: "tier2.visits",
      patientId: patientRef,
    },
    async (tx) => {
      // Treating-physician assertion INSIDE the transaction: at least one
      // visit binding this physician to this patient. RLS already scopes
      // rows; this re-check is the explicit code-level guarantee.
      const treating = (await tx.execute(sql`
        select 1 from tier2.visits
        where patient_id = ${patientRef}
          and physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as unknown[];
      if (treating.length === 0) return null;

      const [patient] = (await tx.execute(sql`
        select id, full_name, phone, date_of_birth
        from tier2.patients where id = ${patientRef}
      `)) as unknown as {
        id: string;
        full_name: string;
        phone: string | null;
        date_of_birth: string | null;
      }[];
      if (!patient) return null;

      const visits = (await tx.execute(sql`
        select v.id, coalesce(v.started_at, v.created_at) as at, v.status,
               n.fields as note_fields, s.summary
        from tier2.visits v
        left join tier2.notes n on n.visit_id = v.id
        left join tier2.visit_summaries s on s.visit_id = v.id
        where v.patient_id = ${patientRef}
          and v.physician_id = ${ctx.memberId}
          and v.status <> 'aborted'
        order by at desc
        limit ${limit}
      `)) as unknown as {
        id: string;
        at: string | Date;
        status: string;
        note_fields: Record<string, unknown> | null;
        summary: string | null;
      }[];

      const prescriptions = (await tx.execute(sql`
        select p.id, p.created_at
        from tier2.prescriptions p
        where p.patient_id = ${patientRef}
          and p.physician_id = ${ctx.memberId}
        order by p.created_at desc
        limit 10
      `)) as unknown as { id: string; created_at: string | Date }[];
      // W5-c: lines are rows now (tier2.prescription_line).
      const lines = await readPrescriptionLines(
        tx,
        prescriptions.map((p) => p.id),
      );

      return { patient, visits, prescriptions, lines };
    },
  );
  if (!data) return null;

  return {
    source: "authorizedPhysicianContext",
    patient: {
      id: data.patient.id,
      fullName: data.patient.full_name,
      phone: data.patient.phone,
      dateOfBirth: data.patient.date_of_birth
        ? String(data.patient.date_of_birth)
        : null,
    },
    visits: data.visits.map((v) => ({
      visitId: v.id,
      date: new Date(v.at).toISOString(),
      status: v.status,
      noteFields: v.note_fields,
      summary: v.summary,
    })),
    prescriptions: data.prescriptions.map((p) => ({
      date: new Date(p.created_at).toISOString(),
      lines: data.lines.get(p.id) ?? [],
    })),
  };
}
