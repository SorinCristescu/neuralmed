import "server-only";

import { and, eq, gt, inArray, lte } from "drizzle-orm";

import { JOIN_CLOSES_AFTER_MINUTES, JOIN_OPENS_MINUTES } from "@/features/telemedicine/call-window";
import { liveState, type LiveState } from "@/features/telemedicine/live";
import { isPhysician } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, teleconsultSessions } from "@/lib/db/tier1/schema";

// The Teleconsultații whose call window is open now, with their live state
// (#253, 5.4b): Azi colours the row of a waiting patient, the bell and a
// chime tell the doctor once (Q-C2), the Recepție sees the state only
// (Q-D3). Tier1 only (who, when, the milestones; no clinical data and no
// audited read), so the shell can ask every 15 s.
//
// A physician sees their own Teleconsultații, everyone else the cabinet's,
// the same rule as Azi.

export type LiveItem = {
  appointmentId: string;
  patientRef: string;
  physicianId: string;
  /** The viewer is the appointment's doctor: the one who may enter the call. */
  mine: boolean;
  startsAt: string;
  endsAt: string;
  state: LiveState | null;
  /** When the patient first came into the waiting room. */
  waitingSince: string | null;
};

export async function listTeleconsultLive(ctx: PracticeContext, now: Date = new Date()): Promise<LiveItem[]> {
  const rows = await db1
    .select({
      appointmentId: appointments.id,
      patientRef: appointments.patientRef,
      physicianId: appointments.physicianId,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      patientArrivedAt: teleconsultSessions.patientArrivedAt,
      patientLastSeenAt: teleconsultSessions.patientLastSeenAt,
      admittedAt: teleconsultSessions.admittedAt,
      endedAt: teleconsultSessions.endedAt,
    })
    .from(appointments)
    .leftJoin(teleconsultSessions, eq(teleconsultSessions.appointmentId, appointments.id))
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.modality, "video"),
        inArray(appointments.status, ["booked", "confirmed"]),
        // The call window (callWindow): opens 10 min before, closes 30 after.
        lte(appointments.startsAt, new Date(now.getTime() + JOIN_OPENS_MINUTES * 60_000)),
        gt(appointments.endsAt, new Date(now.getTime() - JOIN_CLOSES_AFTER_MINUTES * 60_000)),
        ...(isPhysician(ctx) ? [eq(appointments.physicianId, ctx.memberId)] : []),
      ),
    )
    .orderBy(appointments.startsAt);
  return rows.map((r) => {
    const state = liveState(r, now);
    return {
      appointmentId: r.appointmentId,
      patientRef: r.patientRef,
      physicianId: r.physicianId,
      mine: r.physicianId === ctx.memberId,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt.toISOString(),
      state,
      waitingSince: state === "waiting" && r.patientArrivedAt ? r.patientArrivedAt.toISOString() : null,
    };
  });
}

/** The doctor's own patients in the waiting room, for the bell (id + since, the item id of the notification). */
export async function waitingForMe(ctx: PracticeContext, now: Date = new Date()): Promise<LiveItem[]> {
  if (!isPhysician(ctx)) return [];
  return (await listTeleconsultLive(ctx, now)).filter((i) => i.mine && i.state === "waiting");
}
