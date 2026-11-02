import "server-only";

import { and, inArray, isNull, sql } from "drizzle-orm";

import { DOCTOR_ABSENT_AFTER_MINUTES } from "@/features/telemedicine/outcome";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, teleconsultSessions } from "@/lib/db/tier1/schema";
import { deleteMeeting } from "@/lib/video/whereby";
import type { PatientEmailSender } from "@/features/notifications/server/patient-email";
import { sendTeleconsultNotHeld } from "@/features/telemedicine/server/outcome-email";

// «Medicul nu a intrat» (#256, T7): a Teleconsultație whose doctor is not in
// the call 15 minutes after the start ends on its own, as not held by the
// cabinet (the appointment is cancelled, the patient gets an e-mail; in
// Faza B they are refunded in full). The outcome row is the lock, so a run twice marks once, and a doctor
// arriving later finds the call over. The reception test cabinet is left out.

export async function markDoctorAbsent(
  now: Date = new Date(),
  opts: { practiceIds?: string[]; email?: PatientEmailSender } = {},
): Promise<{ appointmentId: string; practiceId: string }[]> {
  const due = new Date(now.getTime() - DOCTOR_ABSENT_AFTER_MINUTES * 60_000);
  const since = new Date(now.getTime() - 24 * 3_600_000);
  const marked = (await db1.execute(sql`
    insert into tier1.teleconsult_outcomes (appointment_id, practice_id, outcome, decided_at)
    select a.id, a.practice_id, 'doctor_absent', ${now.toISOString()}::timestamptz
      from tier1.appointments a
      join tier1.practices p on p.id = a.practice_id
      left join tier1.teleconsult_sessions s on s.appointment_id = a.id
     where a.modality = 'video'
       and a.status in ('booked', 'confirmed')
       and a.starts_at <= ${due.toISOString()}::timestamptz
       and a.starts_at > ${since.toISOString()}::timestamptz
       and s.doctor_joined_at is null
       and coalesce(p.settings->>'receptionTest', '') <> 'true'
       ${opts.practiceIds ? sql`and a.practice_id = any(${sql`ARRAY[${sql.join(opts.practiceIds.map((id) => sql`${id}`), sql`, `)}]::uuid[]`})` : sql``}
    on conflict (appointment_id) do nothing
    returning appointment_id as "appointmentId", practice_id as "practiceId"
  `)) as unknown as { appointmentId: string; practiceId: string }[];
  if (marked.length === 0) return [];
  const ids = marked.map((m) => m.appointmentId);
  await db1
    .update(appointments)
    .set({ status: "cancelled", updatedAt: now })
    .where(and(inArray(appointments.id, ids), inArray(appointments.status, ["booked", "confirmed"])));
  const rooms = await db1
    .update(teleconsultSessions)
    .set({ endedAt: now })
    .where(and(inArray(teleconsultSessions.appointmentId, ids), isNull(teleconsultSessions.endedAt)))
    .returning({ meetingId: teleconsultSessions.meetingId });
  for (const r of rooms) if (r.meetingId) await deleteMeeting(r.meetingId).catch(() => undefined);
  // The patient hears it, with the way to a new hour.
  for (const m of marked) await sendTeleconsultNotHeld({ ...m, outcome: "doctor_absent" }, opts.email);
  return marked;
}

