import "server-only";

import { inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

import {
  runWithAuditedPatientContext,
  runWithAuditedPortalAccount,
  type PatientPortalContext,
  type Tier2Tx,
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

/** A Pacient of the account, with the cabinets that Pacient attends (#82). */
export type PortalPerson = {
  id: string;
  fullName: string;
  relation: "self" | "care";
  practices: PortalPractice[];
};

/** The practice ids a Pacient is engaged with, read under the portal policies. */
async function practiceIdsOf(tx: Tier2Tx, patientId: string): Promise<string[]> {
  const rows = (await tx.execute(sql`
    select created_by_practice_id as practice_id
    from tier2.patients where id = ${patientId}
    union
    select practice_id from tier2.visits where patient_id = ${patientId}
    union
    select practice_id from tier2.consents where patient_id = ${patientId}
  `)) as unknown as { practice_id: string | null }[];
  return rows.map((r) => r.practice_id).filter((id): id is string => id !== null);
}

/** Names are tier1 (non-PHI). */
async function practiceNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db1
    .select({ id: practices.id, name: practices.name })
    .from(practices)
    .where(inArray(practices.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/**
 * The practices one Pacient of the account attends: the account holder by
 * default, or the Persoană în grijă named by `patientId`. A patientId the
 * account is not linked to gives an empty list.
 */
export async function listPortalPractices(ctx: PatientPortalContext, patientId?: string): Promise<PortalPractice[]> {
  const ids = await runWithAuditedPatientContext(
    ctx,
    { action: "portal.read", resourceTable: "tier2.patients" },
    (tx, patient) => practiceIdsOf(tx, patient.id),
    undefined,
    { patientId },
  );
  if (!ids || ids.length === 0) return [];
  const names = await practiceNames(ids);
  return [...names].map(([id, name]) => ({ id, name }));
}

/** Everyone the account sees, each with their cabinets: the portal's start screen. */
export async function listPortalFamily(ctx: PatientPortalContext): Promise<PortalPerson[]> {
  const people = await runWithAuditedPortalAccount(
    ctx,
    { action: "portal.read", resourceTable: "tier2.patients" },
    async (tx, all) => Promise.all(all.map(async (p) => ({ ...p, practiceIds: await practiceIdsOf(tx, p.id) }))),
  );
  if (!people) return [];
  const names = await practiceNames(people.flatMap((p) => p.practiceIds));
  return people.map((p) => ({
    id: p.id,
    fullName: p.fullName,
    relation: p.relation,
    practices: [...new Set(p.practiceIds)].flatMap((id) => (names.has(id) ? [{ id, name: names.get(id)! }] : [])),
  }));
}

/**
 * Is this practice one the Pacient (the holder, or the Persoană în grijă named
 * by `patientId`) is actually engaged with?
 *
 * Called by every declaration action before it writes. Returns false rather
 * than throwing so the caller returns the same GONE the RLS refusal would —
 * nothing an attacker can use to enumerate practices or the account's people.
 */
export async function patientIsAtPractice(
  ctx: PatientPortalContext,
  practiceId: string,
  patientId?: string,
): Promise<boolean> {
  const list = await listPortalPractices(ctx, patientId);
  return list.some((p) => p.id === practiceId);
}
