import { childToName } from "@/features/patients/server/messageSubject";
import { sql } from "drizzle-orm";

import {
  reminderBody,
  sendPracticeWhatsApp,
  type OutboundTransport,
} from "@/features/reception/server/messages";
import {
  pendingInvitationUrl,
  sendFormsReminderEmail,
} from "@/features/onboarding/server/dispatch";
import type { PatientEmailSender } from "@/features/notifications/server/patient-email";
import { toE164 } from "@/lib/phone";
import { formatAppTime } from "@/lib/datetime";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";

import { inngest } from "./client";

// Status-callback URL for one reminder send. IDs and enum only — the webhook
// re-derives everything else server-side; no PHI rides in a URL. Twilio signs
// the full URL (query included), so the params are tamper-evident.
function reminderStatusCallbackUrl(
  practiceId: string,
  appointmentId: string,
  kind: "t24" | "t2",
): string | undefined {
  const base = process.env.APP_URL;
  if (!base) return undefined;
  const url = new URL("/api/webhooks/twilio/status", base);
  url.searchParams.set("kind", `reminder_${kind}`);
  url.searchParams.set("practiceId", practiceId);
  url.searchParams.set("appointmentId", appointmentId);
  return url.toString();
}

// T-24h / T-2h reminders (TASK-052, FR-019), cron */15 per PRD § Inngest.
//
// Exactly-once: each window has a stamp column and the cron CLAIMS by
// stamping in the same UPDATE that selects due rows (claim-first) — two
// overlapping runs can never both send, and a re-run sends nothing. The
// price is at-most-once: a send failure after the claim loses that
// reminder (logged; reminders are best-effort, bookings are not).
//
// A late booking already inside the 2h window gets ONLY the T-2 reminder —
// the T-2 claim back-stamps T-24 so the next run can't send a stale
// "reminder for tomorrow" about an appointment happening within the hour.

type ClaimedReminder = {
  id: string;
  practice_id: string;
  patient_ref: string;
  starts_at: string | Date;
  practice_name: string;
  reception_phone: string;
  physician_name: string;
  visit_type_name: string;
};

const CLAIM_RETURNING = sql`
  returning a.id, a.practice_id, a.patient_ref, a.starts_at,
            p.name as practice_name,
            t.whatsapp_sender_id as reception_phone,
            m.display_name as physician_name, vt.name as visit_type_name
`;

async function claimWindow(
  kind: "t24" | "t2",
  nowIso: string,
): Promise<ClaimedReminder[]> {
  const stamp =
    kind === "t2"
      ? sql`reminder_t2_sent_at = now(),
            reminder_t24_sent_at = coalesce(a.reminder_t24_sent_at, now())`
      : sql`reminder_t24_sent_at = now()`;
  const due =
    kind === "t2"
      ? sql`a.reminder_t2_sent_at is null
            and a.starts_at <= ${nowIso}::timestamptz + interval '2 hours'`
      : sql`a.reminder_t24_sent_at is null
            and a.starts_at <= ${nowIso}::timestamptz + interval '24 hours'`;
  return (await db1.execute(sql`
    update tier1.appointments a
    set ${stamp}
    from tier1.practices p, tier1.cabinet_telephony t, tier1.members m, tier1.visit_types vt
    where p.id = a.practice_id
      and t.practice_id = a.practice_id
      and m.id = a.physician_id
      and vt.id = a.visit_type_id
      -- Reminders go out over WhatsApp, so the practice must have a
      -- REGISTERED WhatsApp sender — and nothing else will do.
      --
      -- ⚠️ This used to coalesce(whatsapp_sender_id, twilio_number), on the
      -- reasoning that a production cabinet serves both channels from one
      -- E.164. True — but only AFTER that number is registered as a WhatsApp
      -- sender, and twilio_number alone cannot tell you whether it was. A
      -- voice-only number in the From field is rejected by Twilio with error
      -- 63007 ("no channel for the From address"), which the catch below then
      -- retried every 15 minutes, forever, for every such practice. The
      -- inbound side (telephony.ts) already resolves on whatsapp_sender_id
      -- exactly; that asymmetry WAS the bug. A cabinet whose WhatsApp sender
      -- is the same E.164 as its voice number records it in this column.
      and t.whatsapp_sender_id is not null
      and t.ai_reception_enabled
      and a.status in ('booked', 'confirmed')
      -- Venit direct (spec #1, D7): the patient is already at the desk.
      and a.channel <> 'direct'
      and a.starts_at > ${nowIso}::timestamptz
      and ${due}
    ${CLAIM_RETURNING}
  `)) as unknown as ClaimedReminder[];
}

async function patientPhone(
  practiceId: string,
  patientRef: string,
): Promise<string | null> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    {
      action: "patient.read",
      resourceTable: "tier2.patients",
      patientId: patientRef,
    },
    async (tx) =>
      (await tx.execute(sql`
        select phone from tier2.patients where id = ${patientRef}
      `)) as unknown as { phone: string | null }[],
  );
  return rows[0]?.phone ?? null;
}

export async function sendDueReminders(
  opts: { now?: Date; transport?: OutboundTransport; email?: PatientEmailSender } = {},
): Promise<{ t24: number; t2: number }> {
  const nowIso = (opts.now ?? new Date()).toISOString();
  const sent = { t24: 0, t2: 0 };

  // T-2 first, so its T-24 back-stamp shields the T-24 claim below.
  for (const kind of ["t2", "t24"] as const) {
    for (const claimed of await claimWindow(kind, nowIso)) {
      // T-24h, forms still not filled: the branded forms e-mail again (plan
      // Pas 6), with a new key, independent of the WhatsApp below, so a
      // patient without WhatsApp is reminded too. Best-effort.
      if (kind === "t24") {
        await sendFormsReminderEmail(claimed.practice_id, claimed.id, { email: opts.email }).catch(
          (err: unknown) =>
            console.error(
              `[reminders] forms e-mail failed for appointment ${claimed.id}:`,
              err instanceof Error ? err.message : err,
            ),
        );
      }
      const stored = await patientPhone(claimed.practice_id, claimed.patient_ref);
      // WhatsApp addressing needs E.164 — convert staff-typed national
      // numbers ("07…" → "+407…"); an unconvertible number can never
      // deliver, so it stays stamped (no point retrying) and is logged.
      const phone = stored ? toE164(stored) : null;
      if (!phone) {
        console.warn(
          `[reminders] appointment ${claimed.id}: no deliverable phone — skipped`,
        );
        continue;
      }
      // T-24h folds in a single pre-visit nudge, but only while something is
      // still unsubmitted (US-012 edge — never blocks the visit).
      //
      // The INVITATION link comes first: it carries every outstanding form
      // including the consents, where the legacy intake token carries exactly
      // one questionnaire and knows nothing about consent. The old token
      // remains the fallback for appointments that predate the assignment
      // engine and therefore have no invitation.
      // The invitation only: the legacy intake link is no longer issued.
      const intakeUrl =
        kind === "t24" ? await pendingInvitationUrl(claimed.practice_id, claimed.id) : null;
      // A minor (spec #1, D10): the reminder names the child. Best effort.
      const forChild =
        await childToName(claimed.practice_id, claimed.patient_ref);
      try {
        const when = formatAppTime(
          new Date(claimed.starts_at),
          "EEEE, d MMMM, 'ora' HH:mm",
        );
        const ok = await sendPracticeWhatsApp(
          {
            practiceId: claimed.practice_id,
            fromNumber: claimed.reception_phone,
            patientPhone: phone,
            body: reminderBody(kind, {
              visitTypeName: claimed.visit_type_name,
              physicianName: claimed.physician_name,
              startsAt: new Date(claimed.starts_at),
              practiceName: claimed.practice_name,
              intakeUrl: intakeUrl ?? undefined,
              forChild,
            }),
            // Approved-template path (spec §15.2/§16): variables 1 practice,
            // 2 visit type, 3 physician, 4 when. Freeform fallback otherwise.
            template: {
              name: kind === "t24" ? "reminder_t24" : "reminder_t2",
              variables: {
                "1": claimed.practice_name,
                "2": claimed.visit_type_name,
                "3": claimed.physician_name,
                "4": when,
              },
            },
            // Delivery-status callback (spec §15.1): IDs only in the URL. On
            // undelivered/failed the status webhook sends the email fallback.
            statusCallback: reminderStatusCallbackUrl(
              claimed.practice_id,
              claimed.id,
              kind,
            ),
          },
          opts.transport,
        );
        if (ok) sent[kind]++;
      } catch (err) {
        // Delivery FAILED (transport error, e.g. a template-window
        // rejection) — revert this window's stamp so the next cron run
        // retries instead of silently losing the reminder for good
        // (phase-3 review). Only the claimed column reverts: a T-2
        // failure keeps its T-24 back-stamp, so a retry can never send a
        // stale "tomorrow" message. Crash-between-send-and-revert still
        // errs on at-most-once, as designed.
        console.error(
          `[reminders] send failed for appointment ${claimed.id} — will retry next run:`,
          err instanceof Error ? err.message : err,
        );
        const stampColumn =
          kind === "t2"
            ? sql`reminder_t2_sent_at = null`
            : sql`reminder_t24_sent_at = null`;
        await db1.execute(sql`
          update tier1.appointments set ${stampColumn} where id = ${claimed.id}
        `);
      }
    }
  }
  return sent;
}

export const sendReminders = inngest.createFunction(
  { id: "send-reminders", triggers: [{ cron: "*/15 * * * *" }] },
  async ({ step }) => {
    const sent = await step.run("send-due-reminders", () => sendDueReminders());
    return { ok: true, ...sent };
  },
);
