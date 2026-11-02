import { sql } from "drizzle-orm";

import type { PatientEmailSender } from "@/features/notifications/server/patient-email";
import type { PushSender } from "@/features/notifications/server/push";
import { pushAppointmentEvent } from "@/features/schedule/server/appointment-push";
import { sendTeleconsultReminder } from "@/features/telemedicine/server/reminder";
import { db1 } from "@/lib/db/tier1/client";

import { inngest } from "./client";

// The Teleconsultație's memento, 10 minutes before (#252, Q-B4): one e-mail
// and one push, when the way into the call opens. Every 5 minutes; a
// Teleconsultație starting within the next 15 minutes and not reminded yet
// is CLAIMED by stamping reminder_t10_sent_at in the selecting UPDATE, so two
// overlapping runs never both send (at-most-once, like the 24 h memento).

type Claimed = { id: string; practice_id: string };

async function claimDue(nowIso: string): Promise<Claimed[]> {
  return (await db1.execute(sql`
    update tier1.appointments a
    set reminder_t10_sent_at = now()
    from tier1.practices p
    where p.id = a.practice_id
      and coalesce(p.settings->>'receptionTest', 'false') <> 'true'
      and a.modality = 'video'
      and a.status in ('booked', 'confirmed')
      and a.reminder_t10_sent_at is null
      and a.starts_at > ${nowIso}::timestamptz
      and a.starts_at <= ${nowIso}::timestamptz + interval '15 minutes'
    returning a.id, a.practice_id
  `)) as unknown as Claimed[];
}

export async function sendDueTeleconsultReminders(
  opts: { now?: Date; email?: PatientEmailSender; push?: PushSender } = {},
): Promise<{ t10: number }> {
  const nowIso = (opts.now ?? new Date()).toISOString();
  let t10 = 0;
  for (const c of await claimDue(nowIso)) {
    if (await sendTeleconsultReminder({ practiceId: c.practice_id, appointmentId: c.id }, opts.email)) t10++;
    await pushAppointmentEvent({ practiceId: c.practice_id, appointmentId: c.id, kind: "teleconsult_soon" }, opts.push);
  }
  return { t10 };
}

export const sendTeleconsultReminders = inngest.createFunction(
  { id: "send-teleconsult-reminders", triggers: [{ cron: "*/5 * * * *" }] },
  async ({ step }) => {
    const sent = await step.run("send-due-teleconsult-reminders", () => sendDueTeleconsultReminders());
    return { ok: true, ...sent };
  },
);
