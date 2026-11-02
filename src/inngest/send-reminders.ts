import { sql } from "drizzle-orm";

import type { PatientEmailSender } from "@/features/notifications/server/patient-email";
import type { PushSender } from "@/features/notifications/server/push";
import { pushAppointmentEvent } from "@/features/schedule/server/appointment-push";
import { sendAppointmentReminder } from "@/features/schedule/server/reminder";
import { db1 } from "@/lib/db/tier1/client";

import { inngest } from "./client";

// The memento, 24 h before (ticket #73, spec #65), cron */15 per PRD § Inngest.
//
// ONE e-mail per Programare, at EVERY Cabinet (WhatsApp or not), to every
// Pacient with an e-mail on the Fișa. The forms reminder is folded into it
// (the forms appear only while some are missing). There is no T-2h memento
// any more: reminder_t2_sent_at is no longer written.
//
// Exactly-once: the cron CLAIMS by stamping reminder_t24_sent_at in the same
// UPDATE that selects due rows (claim-first), so two overlapping runs can
// never both send and a re-run sends nothing. The price is at-most-once: a
// failed send is not retried. It is a 'failed' row in the jurnalul
// emailurilor, which is where «n-am primit nimic» is answered.
//
// A move to a new time clears the stamp (rescheduleAppointmentForContext, #52),
// so the new time is reminded again; a change of Medic at the same time
// keeps it.
//
// Nothing is claimed for:
//   - Venit direct (Canal «direct»): the patient is at the desk;
//   - the reception test cabinet: its bookings are lab runs.
// The demo runs it too (ticket #115): the one patient sender skips a demo
// Pacient's invented address and marks a real one «[Demo]».

type Claimed = { id: string; practice_id: string };

async function claimDue(nowIso: string): Promise<Claimed[]> {
  return (await db1.execute(sql`
    update tier1.appointments a
    set reminder_t24_sent_at = now()
    from tier1.practices p
    where p.id = a.practice_id
      and coalesce(p.settings->>'receptionTest', 'false') <> 'true'
      and a.status in ('booked', 'confirmed')
      and a.channel <> 'direct'
      -- A Teleconsultație has its own memento, 10 minutes before (#252).
      and a.modality = 'office'
      and a.reminder_t24_sent_at is null
      and a.starts_at > ${nowIso}::timestamptz
      and a.starts_at <= ${nowIso}::timestamptz + interval '24 hours'
    returning a.id, a.practice_id
  `)) as unknown as Claimed[];
}

export async function sendDueReminders(
  opts: { now?: Date; email?: PatientEmailSender; push?: PushSender } = {},
): Promise<{ t24: number }> {
  const nowIso = (opts.now ?? new Date()).toISOString();
  let t24 = 0;
  for (const claimed of await claimDue(nowIso)) {
    if (await sendAppointmentReminder({ practiceId: claimed.practice_id, appointmentId: claimed.id }, opts.email)) t24++;
    // The push beside it, to the accounts that see the Pacient (#89).
    await pushAppointmentEvent({ practiceId: claimed.practice_id, appointmentId: claimed.id, kind: "reminder" }, opts.push);
  }
  return { t24 };
}

export const sendReminders = inngest.createFunction(
  { id: "send-reminders", triggers: [{ cron: "*/15 * * * *" }] },
  async ({ step }) => {
    const sent = await step.run("send-due-reminders", () => sendDueReminders());
    return { ok: true, ...sent };
  },
);
