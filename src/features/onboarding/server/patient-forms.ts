import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import type { SendError } from "@/features/onboarding/send-attempts";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, formTemplates, visitTypes } from "@/lib/db/tier1/schema";

// The patient profile's «Formulare» section (docs/plans/formulare-pacient-
// e2e.md, Pas 4): per recent or upcoming appointment, which forms were asked
// for, whether each is done and HOW (link, tablet, paper, verbal), and what
// happened to the link (sent on which channel, opened, completed). Statuses
// only: the answers stay where they are read today (physician-only).

export type PatientFormItem = {
  assignmentId: string;
  title: string;
  isConsent: boolean;
  required: boolean;
  inOfficeOnly: boolean;
  status: "pending" | "in_progress" | "completed" | "expired" | "waived";
  completedAt: string | null;
  /** link · kiosk · staff_assisted · paper · verbal · portal */
  channel: string | null;
};

export type PatientFormsAppointment = {
  appointmentId: string;
  startsAt: string;
  visitTypeName: string | null;
  appointmentStatus: string;
  invitation: {
    id: string;
    status: "sent" | "opened" | "completed" | "expired" | "revoked";
    sentAt: string | null;
    openedAt: string | null;
    channels: string[];
    expiresAt: string;
    hasEmail: boolean;
    hasPhone: boolean;
    /** Attempts at the first message, by the job or by hand (0116). */
    sendAttempts: number;
    /** Why the last attempt failed; null once the link went out. */
    lastSendError: SendError | null;
    lastSendAttemptAt: string | null;
    /** Set after MAX_SEND_ATTEMPTS failures: the job no longer retries it (#74). */
    sendFailedAt: string | null;
  } | null;
  forms: PatientFormItem[];
};

const iso = (v: string | Date | null) => (v ? new Date(v).toISOString() : null);

export async function patientFormsForContext(
  ctx: PracticeContext,
  patientId: string,
): Promise<PatientFormsAppointment[]> {
  const data = await runWithAuditedPracticeContext(
    ctx,
    { action: "form_assignment.read", patientId, resourceTable: "tier2.form_assignment" },
    async (tx) => {
      const forms = (await tx.execute(sql`
        select id, appointment_ref, form_template_ref, is_consent, required, in_office_only,
               status, completed_at, channel
        from tier2.form_assignment
        where patient_id = ${patientId} and practice_id = ${ctx.practiceId}
          and appointment_ref is not null
        order by is_consent desc, assigned_at
      `)) as unknown as {
        id: string;
        appointment_ref: string;
        form_template_ref: string;
        is_consent: boolean;
        required: boolean;
        in_office_only: boolean;
        status: PatientFormItem["status"];
        completed_at: string | Date | null;
        channel: string | null;
      }[];
      const invitations = (await tx.execute(sql`
        select id, appointment_ref, status, sent_at, opened_at, channels, expires_at,
               email is not null as has_email, phone is not null as has_phone,
               send_attempts, last_send_error, last_send_attempt_at, send_failed_at
        from tier2.patient_invitation
        where patient_id = ${patientId} and practice_id = ${ctx.practiceId}
        order by created_at desc
      `)) as unknown as {
        id: string;
        appointment_ref: string | null;
        status: NonNullable<PatientFormsAppointment["invitation"]>["status"];
        sent_at: string | Date | null;
        opened_at: string | Date | null;
        channels: string[] | null;
        expires_at: string | Date;
        has_email: boolean;
        has_phone: boolean;
        send_attempts: number;
        last_send_error: SendError | null;
        last_send_attempt_at: string | Date | null;
        send_failed_at: string | Date | null;
      }[];
      return { forms, invitations };
    },
  );

  const appointmentIds = [...new Set(data.forms.map((f) => f.appointment_ref))];
  if (appointmentIds.length === 0) return [];

  // Recent and upcoming only: the last 60 days onward, newest first.
  const since = new Date(Date.now() - 60 * 86_400_000);
  const appts = await db1
    .select({
      id: appointments.id,
      startsAt: appointments.startsAt,
      status: appointments.status,
      visitTypeName: visitTypes.name,
    })
    .from(appointments)
    .leftJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        inArray(appointments.id, appointmentIds),
        sql`${appointments.startsAt} >= ${since.toISOString()}::timestamptz`,
      ),
    );
  if (appts.length === 0) return [];

  const templateIds = [...new Set(data.forms.map((f) => f.form_template_ref))];
  const names = new Map(
    (
      await db1
        .select({ id: formTemplates.id, name: formTemplates.name })
        .from(formTemplates)
        .where(inArray(formTemplates.id, templateIds))
    ).map((t) => [t.id, t.name]),
  );

  return appts
    .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())
    .map((a) => {
      const inv = data.invitations.find((i) => i.appointment_ref === a.id) ?? null;
      return {
        appointmentId: a.id,
        startsAt: a.startsAt.toISOString(),
        visitTypeName: a.visitTypeName ?? null,
        appointmentStatus: a.status,
        invitation: inv
          ? {
              id: inv.id,
              status: inv.status,
              sentAt: iso(inv.sent_at),
              openedAt: iso(inv.opened_at),
              channels: inv.channels ?? [],
              expiresAt: new Date(inv.expires_at).toISOString(),
              hasEmail: inv.has_email,
              hasPhone: inv.has_phone,
              sendAttempts: inv.send_attempts,
              lastSendError: inv.last_send_error,
              lastSendAttemptAt: iso(inv.last_send_attempt_at),
              sendFailedAt: iso(inv.send_failed_at),
            }
          : null,
        forms: data.forms
          .filter((f) => f.appointment_ref === a.id)
          .map((f) => ({
            assignmentId: f.id,
            title: names.get(f.form_template_ref) ?? "Formular",
            isConsent: f.is_consent,
            required: f.required,
            inOfficeOnly: f.in_office_only,
            status: f.status,
            completedAt: iso(f.completed_at),
            channel: f.channel,
          })),
      };
    });
}
