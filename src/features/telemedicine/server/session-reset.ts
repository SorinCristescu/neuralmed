import "server-only";

import { eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { teleconsultSessions } from "@/lib/db/tier1/schema";
import { deleteMeeting } from "@/lib/video/whereby";

// Its own module: the calendar's reschedule calls it, and call.ts sits on
// top of the portal and the schedule.

/**
 * Forget a Teleconsultație's call (the appointment moved to a new hour): the
 * session row and its Whereby room go, so the first entry at the new hour
 * makes a new room. The journal of the old hour stays (close.ts). Nothing to
 * do for an appointment at the cabinet.
 */
export async function resetTeleconsultSession(appointmentId: string): Promise<void> {
  const [gone] = await db1
    .delete(teleconsultSessions)
    .where(eq(teleconsultSessions.appointmentId, appointmentId))
    .returning({ meetingId: teleconsultSessions.meetingId });
  if (gone?.meetingId) await deleteMeeting(gone.meetingId).catch(() => undefined);
}
