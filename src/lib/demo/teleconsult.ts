import "server-only";

import { and, asc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";

import { callWindow } from "@/features/telemedicine/call-window";
import { resetTeleconsultSession } from "@/features/telemedicine/server/session-reset";
import type { PracticeContext } from "@/lib/auth/context";
import { formatAppTime, fromAppTime } from "@/lib/datetime";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, teleconsultOutcomes, teleconsultSessions } from "@/lib/db/tier1/schema";
import { demoTeleconsultSlot, GRID_MIN, VIDEO_START } from "@/lib/demo/blueprint/calendar";
import { minutesOf, timeOf } from "@/lib/demo/blueprint/dates";
import { isDemo } from "@/lib/demo/mode";

// The demo's Teleconsultație of the day (#257). The cabinet is seeded at
// night, but a visitor comes at any hour: when Azi opens and none of the
// doctor's Teleconsultații has its call open, the first one nobody has
// entered yet moves to the slot that is open now (video hours only). Demo
// deployment only; the nightly crons that would close it do not run there.

type Row = { id: string; startsAt: Date; endsAt: Date; entered: boolean };

export async function keepDemoTeleconsultOpen(ctx: PracticeContext, now: Date = new Date()): Promise<void> {
  if (!isDemo() || ctx.clinicalRole !== "physician") return;
  const day = formatAppTime(now, "yyyy-MM-dd");
  const rows: Row[] = await db1
    .select({
      id: appointments.id,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      entered: sql<boolean>`coalesce(${teleconsultSessions.doctorJoinedAt} is not null or ${teleconsultSessions.endedAt} is not null, false)`,
    })
    .from(appointments)
    .leftJoin(teleconsultOutcomes, eq(teleconsultOutcomes.appointmentId, appointments.id))
    .leftJoin(teleconsultSessions, eq(teleconsultSessions.appointmentId, appointments.id))
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.physicianId, ctx.memberId),
        eq(appointments.modality, "video"),
        inArray(appointments.status, ["booked", "confirmed"]),
        gte(appointments.startsAt, fromAppTime(`${day}T00:00:00`)),
        lt(appointments.startsAt, fromAppTime(`${day}T23:59:59.999`)),
        isNull(teleconsultOutcomes.appointmentId),
      ),
    )
    .orderBy(asc(appointments.startsAt));
  if (rows.some((r) => callWindow(r, now) === "open")) return;
  const moving = rows.find((r) => !r.entered);
  if (!moving) return;

  const duration = Math.round((moving.endsAt.getTime() - moving.startsAt.getTime()) / 60_000);
  const nowMinute = minutesOf(formatAppTime(now, "HH:mm"));
  const slot = demoTeleconsultSlot(nowMinute, duration);
  if (slot === null) return;
  // The open slot, else the one before it (its call is still open too).
  for (const start of [slot, slot - GRID_MIN.owner].filter((m) => m >= minutesOf(VIDEO_START))) {
    const startsAt = fromAppTime(`${day}T${timeOf(start)}:00`);
    const endsAt = new Date(startsAt.getTime() + duration * 60_000);
    const [busy] = await db1
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(appointments.physicianId, ctx.memberId),
          ne(appointments.id, moving.id),
          ne(appointments.status, "cancelled"),
          lt(appointments.startsAt, endsAt),
          sql`${appointments.endsAt} > ${startsAt.toISOString()}::timestamptz`,
        ),
      )
      .limit(1);
    if (busy) continue;
    try {
      await db1.update(appointments).set({ startsAt, endsAt, updatedAt: now }).where(eq(appointments.id, moving.id));
      await resetTeleconsultSession(moving.id);
    } catch (err) {
      // Another tab moved it first (the exclusion constraint): nothing to do.
      console.warn("[demo] teleconsult not moved:", err instanceof Error ? err.message : err);
    }
    return;
  }
}
