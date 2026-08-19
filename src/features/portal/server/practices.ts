import "server-only";

import { inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

import {
  runWithAuditedPatientContext,
  type PatientPortalContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// The practices a portal patient is actually engaged with (W10 UI, phase C).
//
// ⚠️ THIS IS A SECURITY BOUNDARY, NOT A CONVENIENCE. Every declaration action
// takes a practiceId from the client, and the 0070 portal INSERT policies scope
// by PATIENT (`patient_id IN portal_patient_ids()`) — they do NOT check the
// practice. Without this list a patient could:
//
//   · inject a declared allergy into the record of a practice they have never
//     visited, which that practice's practice-scoped SELECT would then show;
//   · grant a consent to an arbitrary practice — and a consent row is one of
//     the four branches of tier2.patient_visible(), so that would MANUFACTURE
//     visibility of themselves to a practice that never treated them.
//
// So the action layer validates practiceId against this list. Widening the RLS
// policies to check the practice too would be the belt to this braces, but that
// is a migration; this is the layer that must not be skipped today.
//
// The branches mirror tier2.patient_visible() from the patient's side —
// registered by, treated by, or consented to. `practice_patient` is omitted
// because it has no portal SELECT policy, so a patient context cannot read it;
// a patient linked ONLY that way and by nothing else is not a case the portal
// can currently produce.

export type PortalPractice = { id: string; name: string };

export async function listPortalPractices(
  ctx: PatientPortalContext,
): Promise<PortalPractice[]> {
  const ids = await runWithAuditedPatientContext(
    ctx,
    { action: "portal.read", resourceTable: "tier2.patients" },
    async (tx, patient) => {
      const rows = (await tx.execute(sql`
        select created_by_practice_id as practice_id
        from tier2.patients where id = ${patient.id}
        union
        select practice_id from tier2.visits where patient_id = ${patient.id}
        union
        select practice_id from tier2.consents where patient_id = ${patient.id}
      `)) as unknown as { practice_id: string | null }[];
      return rows
        .map((r) => r.practice_id)
        .filter((id): id is string => id !== null);
    },
  );
  if (!ids || ids.length === 0) return [];

  // Names are tier1 (non-PHI).
  const rows = await db1
    .select({ id: practices.id, name: practices.name })
    .from(practices)
    .where(inArray(practices.id, [...new Set(ids)]));
  return rows.map((r) => ({ id: r.id, name: r.name }));
}

/**
 * Is this practice one the patient is actually engaged with?
 *
 * Called by every declaration action before it writes. Returns false rather
 * than throwing so the caller returns the same GONE the RLS refusal would —
 * nothing an attacker can use to enumerate practices.
 */
export async function patientIsAtPractice(
  ctx: PatientPortalContext,
  practiceId: string,
): Promise<boolean> {
  const list = await listPortalPractices(ctx);
  return list.some((p) => p.id === practiceId);
}
