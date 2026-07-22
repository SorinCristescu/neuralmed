import "server-only";

import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";

// Billing optimization alerts (TASK-092, reports doc §2.3): the
// documented-vs-billed flag. 🟡 ALERT-ONLY by explicit design — this module
// surfaces confirmed visits that never produced an invoice; it never
// creates one (billing completion is a human decision; the invoice cron
// already covers priced visit types, so a hit here usually means an
// unpriced visit type or a walk-in without an appointment).
//
// Scope mirrors the invoicing UI (TASK-067): admin sees the practice,
// a physician sees their own visits.

const LOOKBACK_DAYS = 60;

export type UnbilledVisit = {
  visitId: string;
  confirmedAt: string;
  patientName: string;
  physicianName: string;
  visitTypeName: string | null; // null = walk-in / no appointment linkage
};

export async function unbilledConfirmedVisits(
  ctx: PracticeContext,
  scope: { isAdmin: boolean; physicianId: string },
): Promise<UnbilledVisit[]> {
  // tier2: confirmed visits in the window; tier1 invoice/appointment/type
  // linkage resolved after (invoices are keyed on appointment_id).
  const visits = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits" },
    async (tx) =>
      (await tx.execute(sql`
        select v.id, v.appointment_id, v.physician_id, p.full_name,
               n.confirmed_at
        from tier2.visits v
        join tier2.notes n on n.visit_id = v.id
        join tier2.patients p on p.id = v.patient_id
        where v.practice_id = ${ctx.practiceId}
          and v.status in ('confirmed', 'manual')
          and n.confirmed_at > now() - make_interval(days => ${LOOKBACK_DAYS})
          ${scope.isAdmin ? sql`` : sql`and v.physician_id = ${scope.physicianId}`}
        order by n.confirmed_at desc
        limit 200
      `)) as unknown as {
        id: string;
        appointment_id: string | null;
        physician_id: string;
        full_name: string;
        confirmed_at: string | Date;
      }[],
  );
  if (visits.length === 0) return [];

  const apptIds = visits
    .map((v) => v.appointment_id)
    .filter((id): id is string => id !== null);
  const billed = apptIds.length
    ? ((await db1.execute(sql`
        select appointment_id from tier1.invoices
        where practice_id = ${ctx.practiceId}
          and appointment_id in (${sql.join(apptIds.map((id) => sql`${id}`), sql`, `)})
          and status <> 'void'
      `)) as unknown as { appointment_id: string }[])
    : [];
  const billedSet = new Set(billed.map((b) => b.appointment_id));

  const typeRows = apptIds.length
    ? ((await db1.execute(sql`
        select a.id, vt.name from tier1.appointments a
        left join tier1.visit_types vt on vt.id = a.visit_type_id
        where a.practice_id = ${ctx.practiceId}
          and a.id in (${sql.join(apptIds.map((id) => sql`${id}`), sql`, `)})
      `)) as unknown as { id: string; name: string | null }[])
    : [];
  const typeByAppt = new Map(typeRows.map((r) => [r.id, r.name]));

  const physicians = (await db1.execute(sql`
    select id, display_name from tier1.members
    where practice_id = ${ctx.practiceId}
  `)) as unknown as { id: string; display_name: string }[];
  const nameById = new Map(physicians.map((m) => [m.id, m.display_name]));

  return visits
    .filter((v) => !(v.appointment_id && billedSet.has(v.appointment_id)))
    .map((v) => ({
      visitId: v.id,
      confirmedAt: new Date(v.confirmed_at).toISOString(),
      patientName: v.full_name,
      physicianName: nameById.get(v.physician_id) ?? "necunoscut",
      visitTypeName: v.appointment_id
        ? (typeByAppt.get(v.appointment_id) ?? null)
        : null,
    }));
}
