import "server-only";

import { eq, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { followupInviteEmail } from "@/features/followup/followup-email";
import { sendPatientEmail, type PatientEmailSender } from "@/features/notifications/server/patient-email";
import { defaultSender, type PushSender } from "@/features/notifications/server/push";
import { patientAccountsEnabled } from "@/features/portal/patient-accounts";
import { notifyPatient } from "@/features/portal/server/push";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// The follow-up goes out again (ticket #93): when it falls due, the patient is
// asked by e-mail and push to answer it in the portal. It replaces the
// WhatsApp send-followups cron (TASK-061, removed with ADR-0002) and keeps its
// discipline: claim first (one UPDATE stamps status 'sent' and returns the
// due rows), so two overlapping runs never announce one follow-up twice. A
// failed e-mail does not revert the claim: the follow-up is in the portal
// either way.
//
// tier2.followups is practice-scoped under RLS, so the run walks the practices
// from tier1 and opens a member-less system context for each (0033).
// Off unless PATIENT_ACCOUNTS_ENABLED=1: nothing is claimed, the rows wait.

/** The questionnaire in the portal. */
export const followupPath = (followupId: string) => `/portal/follow-up/${followupId}`;

type Claimed = { id: string; patient_id: string; physician_id: string };

async function claimDue(practiceId: string, nowIso: string): Promise<Claimed[]> {
  return (await runWithAuditedSystemContext(
    practiceId,
    { action: "followup.write", resourceTable: "tier2.followups" },
    (tx) =>
      tx.execute(sql`
        update tier2.followups
           set status = 'sent', sent_at = now()
         where practice_id = ${practiceId}
           and status = 'scheduled'
           and scheduled_at <= ${nowIso}::timestamptz
        returning id, patient_id, physician_id
      `),
  )) as unknown as Claimed[];
}

async function recipient(practiceId: string, patientId: string) {
  const [row] = (await runWithAuditedSystemContext(
    practiceId,
    { action: "patient.read", resourceTable: "tier2.patients", resourceId: patientId, patientId },
    (tx) =>
      tx.execute(sql`
        select full_name, message_email, guardian_email is not null as via_guardian
          from tier2.patients where id = ${patientId}
      `),
  )) as unknown as { full_name: string; message_email: string | null; via_guardian: boolean }[];
  return row ?? null;
}

export async function sendDueFollowups(
  opts: {
    now?: Date;
    /** A shard key for the cron, and the seam the isolation tests scope with. */
    practiceIds?: string[];
    enabled?: boolean;
    email?: PatientEmailSender;
    push?: PushSender;
  } = {},
): Promise<{ sent: number; emailed: number }> {
  if (!(opts.enabled ?? patientAccountsEnabled())) return { sent: 0, emailed: 0 };
  const nowIso = (opts.now ?? new Date()).toISOString();
  const base = (process.env.APP_URL ?? "").trim().replace(/\/$/, "");

  const practiceRows = await db1
    .select({ id: practices.id, name: practices.name })
    .from(practices)
    .where(opts.practiceIds ? inArray(practices.id, opts.practiceIds) : undefined);

  let sent = 0;
  let emailed = 0;
  for (const practice of practiceRows) {
    const claimed = await claimDue(practice.id, nowIso);
    for (const f of claimed) {
      sent++;
      const path = followupPath(f.id);
      await notifyPatient(
        {
          practiceId: practice.id,
          patientId: f.patient_id,
          payload: { title: "Cum vă simțiți?", body: `${practice.name}: câteva întrebări după consultație.`, url: path, tag: `followup-${f.id}` },
        },
        opts.push ?? defaultSender,
      );
      const who = await recipient(practice.id, f.patient_id);
      if (!who?.message_email) continue;
      const [doctor] = await db1.select({ name: members.displayName }).from(members).where(eq(members.id, f.physician_id)).limit(1);
      const mail = followupInviteEmail({
        practiceName: practice.name,
        physicianName: doctor?.name ?? "Medicul dumneavoastră",
        forChild: who.via_guardian ? who.full_name.split(" ")[0] : null,
        followupUrl: `${base}${path}`,
        assetBase: process.env.APP_URL,
      });
      const ok = await (opts.email ?? sendPatientEmail)({
        kind: "followup_invite",
        practiceId: practice.id,
        to: who.message_email,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      }).catch(() => false);
      if (ok) emailed++;
    }
  }
  return { sent, emailed };
}
