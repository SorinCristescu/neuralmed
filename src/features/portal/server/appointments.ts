import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { runWithAuditedPortalAccount, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// The account's Programări, read-only (#142): every Pacient the account sees
// (#82), at every cabinet. Confirming, moving and cancelling come with #86.
//
// The Pacienți come from the verified account (runWithAuditedPortalAccount,
// one audit row each); the appointments are tier1 rows keyed by those ids,
// so nothing a request carries can widen the list.

export type PortalAppointmentStatus = "booked" | "confirmed" | "completed" | "no_show" | "cancelled";

export type PortalAppointment = {
  id: string;
  patientId: string;
  practiceName: string;
  physicianName: string;
  visitTypeName: string;
  startsAt: string; // ISO instant
  endsAt: string;
  status: PortalAppointmentStatus;
};

export async function listPortalAppointments(ctx: PatientPortalContext): Promise<PortalAppointment[]> {
  const ids = await runWithAuditedPortalAccount(
    ctx,
    { action: "portal.read", resourceTable: "tier1.appointments" },
    async (_tx, people) => people.map((p) => p.id),
  );
  if (!ids || ids.length === 0) return [];

  const rows = await db1
    .select({
      id: appointments.id,
      patientId: appointments.patientRef,
      practiceName: practices.name,
      physicianName: members.displayName,
      visitTypeName: visitTypes.name,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      status: appointments.status,
    })
    .from(appointments)
    .innerJoin(practices, eq(practices.id, appointments.practiceId))
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .innerJoin(members, and(eq(members.id, appointments.physicianId), eq(members.practiceId, appointments.practiceId)))
    .where(inArray(appointments.patientRef, ids))
    .orderBy(appointments.startsAt);

  return rows.map((r) => ({
    id: r.id,
    patientId: r.patientId,
    practiceName: r.practiceName,
    physicianName: r.physicianName ?? "Medic",
    visitTypeName: r.visitTypeName,
    startsAt: new Date(r.startsAt).toISOString(),
    endsAt: new Date(r.endsAt).toISOString(),
    status: r.status as PortalAppointmentStatus,
  }));
}
