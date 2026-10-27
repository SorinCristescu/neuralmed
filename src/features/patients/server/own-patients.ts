import "server-only";

import { and, eq, gte, inArray } from "drizzle-orm";
import { sql, type SQL } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments } from "@/lib/db/tier1/schema";

// "My patient", the ONE rule (#96, #130): a patient with a consultation under
// this physician, or with an appointment with them, upcoming or from the last
// 12 months, whatever its status. A first-visit patient on today's list is the
// doctor's patient before any consultation exists. A colleague's patient is
// neither. The assistant finds patients by it (tools.read.ts); the patient
// list filters by it («Pacienții mei»).
//
// The two halves live in two tiers: consultations in tier2, appointments in
// tier1. So the rule is a tier2 predicate (treatedByMe) plus the ids booked
// with me, read from tier1 first.

export const BOOKING_LOOKBACK_MS = 365 * 86_400_000;

/** Tier2: the patient in `patientId` has a consultation under me. */
export function treatedByMe(ctx: PracticeContext, patientId: SQL): SQL {
  return sql`exists (select 1 from tier2.visits v where v.patient_id = ${patientId} and v.physician_id = ${ctx.memberId})`;
}

const inWindow = (ctx: PracticeContext, now: number) =>
  and(
    eq(appointments.practiceId, ctx.practiceId),
    eq(appointments.physicianId, ctx.memberId),
    gte(appointments.startsAt, new Date(now - BOOKING_LOOKBACK_MS)),
  );

/** Of `patientIds`, the ones booked with me (in the window), with my next appointment. */
export async function bookedWithMe(
  ctx: PracticeContext,
  patientIds: string[],
): Promise<Map<string, Date | null>> {
  if (patientIds.length === 0) return new Map();
  const now = Date.now();
  const rows = await db1
    .select({ ref: appointments.patientRef, startsAt: appointments.startsAt, status: appointments.status })
    .from(appointments)
    .where(and(inWindow(ctx, now), inArray(appointments.patientRef, patientIds)));
  const next = new Map<string, Date | null>();
  for (const r of rows) {
    const at = new Date(r.startsAt);
    const upcoming = at.getTime() >= now && (r.status === "booked" || r.status === "confirmed");
    const prev = next.get(r.ref) ?? null;
    next.set(r.ref, upcoming && (!prev || at < prev) ? at : prev);
  }
  return next;
}

/**
 * Tier2 predicate for the whole rule on `patientId`: treated by me, or one of
 * the patients booked with me in the window.
 */
export async function ownPatientPredicate(ctx: PracticeContext, patientId: SQL): Promise<SQL> {
  const rows = await db1
    .selectDistinct({ ref: appointments.patientRef })
    .from(appointments)
    .where(inWindow(ctx, Date.now()));
  const treated = treatedByMe(ctx, patientId);
  if (rows.length === 0) return treated;
  const booked = sql.join(
    rows.map((r) => sql`${r.ref}::uuid`),
    sql`, `,
  );
  return sql`(${treated} or ${patientId} in (${booked}))`;
}
