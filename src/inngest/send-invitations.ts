import { and, eq, inArray, sql } from "drizzle-orm";

import { dispatchSettingsFrom } from "@/features/onboarding/dispatch-settings";
import { sendInvitation } from "@/features/onboarding/server/dispatch";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, practices } from "@/lib/db/tier1/schema";

import { isReceptionTestSettings } from "@/features/reception-lab/testCabinet";

import { inngest } from "./client";
import { isDemo } from "@/lib/demo/mode";

// Deliver the form invitations that are due (W9 / 0075).
//
// Until now `patient_invitation` rows were minted at booking and never sent —
// the practice could see that a patient owed a GDPR consent and had no way to
// ask for it. This is the job that asks.
//
// ⚠️ PER-PRACTICE, NOT ONE GLOBAL CLAIM. patient_invitation is tier2 with FORCE
// RLS: a sweep without `app.practice_id` set returns ZERO ROWS and no error, so
// the cron would run green forever while sending nothing. The claim therefore
// happens inside a per-practice system context — the send-followups.ts shape,
// not the send-reminders.ts one (that table is tier1).
//
// ⚠️ THE CLAIM IS NOT THE STAMP HERE. The reminder cron stamps as it selects,
// accepting at-most-once. This one cannot: the link SECRET is minted at send
// time (invitation.ts), so a row stamped before sending would leave a patient
// with a rotated token and no message. `sent_at` is written by sendInvitation
// only after a transport reported delivery — so a failed send is simply picked
// up next run, and the price is at-LEAST-once (a duplicate invitation message,
// which is a nuisance) instead of at-most-once (a patient never asked for
// consent, which is a compliance gap).
//
// ⚠️ BUT NOT FOREVER (#74). Each failed attempt is kept on the invitation
// (send_attempts, last_send_error, 0116), and the third marks it failed
// (send_failed_at): the claim skips it from then on. Recepția sees the
// failure on the Fișă and can resend by hand («Retrimite linkul»).

const BATCH_PER_PRACTICE = 50;

type DueRow = { id: string; created_at: string };

async function claimDue(
  practiceId: string,
  nowIso: string,
  delayHours: number,
  urgentAppointmentIds: string[],
): Promise<DueRow[]> {
  return runWithAuditedSystemContext(
    practiceId,
    { action: "invitation.read", resourceTable: "tier2.patient_invitation" },
    async (tx) =>
      (await tx.execute(sql`
        select id, created_at
        from tier2.patient_invitation
        where sent_at is null
          and send_failed_at is null
          and status in ('sent', 'opened')
          -- An invitation made only for the front desk's QR has no address
          -- (form-qr.ts): there is nothing to send it to.
          and (phone is not null or email is not null)
          and expires_at > ${nowIso}::timestamptz
          and (
            created_at <= ${nowIso}::timestamptz - make_interval(hours => ${delayHours})
            ${
              urgentAppointmentIds.length > 0
                ? sql`or appointment_ref in (${sql.join(
                    urgentAppointmentIds.map((id) => sql`${id}`),
                    sql`, `,
                  )})`
                : sql``
            }
          )
        order by created_at
        limit ${BATCH_PER_PRACTICE}
      `)) as unknown as DueRow[],
  );
}

// Appointments starting within the practice's beforeAppointmentHours window:
// their invitations go out NOW even if the after-registration delay has not
// elapsed — "forms at least N hours before the visit" beats "N hours after
// registration" when the two collide (a same-day booking, typically).
// Resolved on tier1 (the tier2 worker has no grant on appointments).
async function appointmentsInsideWindow(
  practiceId: string,
  nowIso: string,
  beforeHours: number,
): Promise<string[]> {
  if (!Number.isFinite(beforeHours) || beforeHours <= 0) return [];
  const rows = await db1
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        eq(appointments.practiceId, practiceId),
        sql`${appointments.startsAt} > ${nowIso}::timestamptz`,
        sql`${appointments.startsAt} <= ${nowIso}::timestamptz + make_interval(hours => ${beforeHours})`,
        inArray(appointments.status, ["booked", "confirmed"]),
      ),
    );
  return rows.map((r) => r.id);
}

export async function sendDueInvitations(
  opts: {
    now?: Date;
    practiceIds?: string[];
    /** Injectable for tests; defaults to the real transports. */
    transports?: Parameters<typeof sendInvitation>[0]["transports"];
  } = {},
): Promise<{ sent: number; failed: number }> {
  const nowIso = (opts.now ?? new Date()).toISOString();
  let sent = 0;
  let failed = 0;

  // ponytail: per-practice scan, same ceiling as send-followups — shard via
  // practiceIds if the practice count outgrows a 15-minute window.
  const rows = await db1
    .select({ id: practices.id, settings: practices.settings })
    .from(practices)
    .where(
      opts.practiceIds
        ? and(inArray(practices.id, opts.practiceIds), eq(practices.id, practices.id))
        : sql`true`,
    );

  for (const practice of rows) {
    // Configurare recepție's test cabinet: an address typed in the lab must
    // never receive a real message.
    if (isReceptionTestSettings(practice.settings)) continue;
    // The delay is the practice's own setting. Consents lead: they gate the
    // visit, so the whole invitation follows the soonest rule rather than
    // holding the consent back for the slowest form on the link.
    const settings = dispatchSettingsFrom(practice.settings);
    const settingsDelay = Math.min(
      ...Object.values(settings.kinds)
        .filter((k) => k.enabled)
        .map((k) => k.afterRegistrationHours),
    );
    if (!Number.isFinite(settingsDelay)) continue;
    // The demo shows the flow to someone testing it now: the link leaves at
    // the next run (≤ 15 minutes), not hours later (plan Pas 7).
    const delayHours = isDemo() ? 0 : settingsDelay;
    const beforeHours = Math.min(
      ...Object.values(settings.kinds)
        .filter((k) => k.enabled)
        .map((k) => k.beforeAppointmentHours),
    );

    const urgent = await appointmentsInsideWindow(practice.id, nowIso, beforeHours);
    const due = await claimDue(practice.id, nowIso, delayHours, urgent);
    for (const invitation of due) {
      const result = await sendInvitation({
        practiceId: practice.id,
        invitationId: invitation.id,
        transports: opts.transports,
      });
      if (result.ok) sent += 1;
      else {
        failed += 1;
        // Not an error: a practice with no WhatsApp sender and a patient with
        // no email has nothing to send on. sendInvitation kept the attempt and
        // why; it is retried up to MAX_SEND_ATTEMPTS times, then marked failed and
        // shown on the Fișă.
        console.warn(
          `[invitations] ${invitation.id} not sent (${result.reason})`,
        );
      }
    }
  }

  return { sent, failed };
}

export const sendInvitations = inngest.createFunction(
  { id: "send-invitations", triggers: [{ cron: "*/15 * * * *" }] },
  async ({ step }) => {
    const result = await step.run("send-due-invitations", () => sendDueInvitations());
    return { ok: true, ...result };
  },
);
