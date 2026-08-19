import "server-only";

import { sql } from "drizzle-orm";

import {
  runWithAuditedPatientContext,
  type PatientPortalContext,
} from "@/lib/db/session";

// The patient's own declarations, read back (W10 UI, plan phase C).
//
// §10.1 describes the portal as "a CURATED view, not the raw clinical note".
// This is the curated half a patient contributed themselves — what they told
// each practice, and whether a physician has confirmed it yet.
//
// 🔴 THE CONFIRMED FLAG IS SHOWN, NOT HIDDEN. §10.3 requires an uploaded
// document to be "visibly marked as unreviewed"; the same honesty applies to a
// declaration. A patient who declared a penicillin allergy should be able to
// see that their physician has not yet confirmed it — presenting it as settled
// record would misrepresent what the practice actually holds.

export type MyDeclaration = {
  id: string;
  label: string;
  detail: string | null;
  practiceId: string;
  /** false ⇒ render the "în așteptarea confirmării" marker. */
  confirmed: boolean;
  recordedAt: string;
};

export type MyDeclarations = {
  allergies: MyDeclaration[];
  medication: MyDeclaration[];
  supplements: MyDeclaration[];
  history: MyDeclaration[];
};

const EMPTY: MyDeclarations = {
  allergies: [],
  medication: [],
  supplements: [],
  history: [],
};

export async function listMyDeclarations(
  ctx: PatientPortalContext,
): Promise<MyDeclarations> {
  const data = await runWithAuditedPatientContext(
    ctx,
    { action: "portal.read", resourceTable: "tier2.patient_allergy" },
    async (tx, patient) => {
      const allergies = (await tx.execute(sql`
        select id, allergen_text, reaction_text, practice_id,
               confirmed_at, recorded_at
        from tier2.patient_allergy
        where patient_id = ${patient.id} and status = 'active'
        order by recorded_at desc
      `)) as unknown as {
        id: string;
        allergen_text: string;
        reaction_text: string | null;
        practice_id: string;
        confirmed_at: string | Date | null;
        recorded_at: string | Date;
      }[];

      const medication = (await tx.execute(sql`
        select id, coalesce(free_text, cim_code) as label, dose, frequency,
               practice_id, confirmed_at, recorded_at
        from tier2.patient_medication
        where patient_id = ${patient.id} and status = 'active'
        order by recorded_at desc
      `)) as unknown as {
        id: string;
        label: string;
        dose: string | null;
        frequency: string | null;
        practice_id: string;
        confirmed_at: string | Date | null;
        recorded_at: string | Date;
      }[];

      // ⚠️ tier2.patient_supplement has NO confirmation columns — W3's
      // "supplements cannot reach a prescription field" is enforced by their
      // absence. So there is nothing to select here, and nothing to render as
      // pending: a supplement is a standing declaration, not a candidate for
      // the record.
      const supplements = (await tx.execute(sql`
        select id, free_text as label, dose, practice_id, recorded_at
        from tier2.patient_supplement
        where patient_id = ${patient.id} and status = 'active'
        order by recorded_at desc
      `)) as unknown as {
        id: string;
        label: string;
        dose: string | null;
        practice_id: string;
        recorded_at: string | Date;
      }[];

      const history = (await tx.execute(sql`
        select id, description, category, practice_id, confirmed_at, recorded_at
        from tier2.patient_history_item
        where patient_id = ${patient.id} and status = 'active'
        order by recorded_at desc
      `)) as unknown as {
        id: string;
        description: string;
        category: string;
        practice_id: string;
        confirmed_at: string | Date | null;
        recorded_at: string | Date;
      }[];

      return { allergies, medication, supplements, history };
    },
  );
  if (!data) return EMPTY;

  const iso = (v: string | Date) => new Date(v).toISOString();
  return {
    allergies: data.allergies.map((r) => ({
      id: r.id,
      label: r.allergen_text,
      detail: r.reaction_text,
      practiceId: r.practice_id,
      confirmed: r.confirmed_at !== null,
      recordedAt: iso(r.recorded_at),
    })),
    medication: data.medication.map((r) => ({
      id: r.id,
      label: r.label,
      detail: [r.dose, r.frequency].filter(Boolean).join(" · ") || null,
      practiceId: r.practice_id,
      confirmed: r.confirmed_at !== null,
      recordedAt: iso(r.recorded_at),
    })),
    supplements: data.supplements.map((r) => ({
      id: r.id,
      label: r.label,
      detail: r.dose,
      practiceId: r.practice_id,
      // A supplement has no confirmation lifecycle — see the query comment.
      // Reported as confirmed so the UI does not mark it "pending" forever.
      confirmed: true,
      recordedAt: iso(r.recorded_at),
    })),
    history: data.history.map((r) => ({
      id: r.id,
      label: r.description,
      detail: r.category,
      practiceId: r.practice_id,
      confirmed: r.confirmed_at !== null,
      recordedAt: iso(r.recorded_at),
    })),
  };
}
