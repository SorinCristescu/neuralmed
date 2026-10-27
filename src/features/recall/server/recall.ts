import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { sendPatientEmail, type PatientEmailSender } from "@/features/notifications/server/patient-email";
import { recallEmail } from "@/features/recall/recall-email";
import { unsubscribe, unsubscribeSecret } from "@/features/workflows/server/outreach";
import { unsubscribeToken, type TokenList } from "@/features/workflows/unsubscribe";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext, runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { patientNotificationPrefs, practices } from "@/lib/db/tier1/schema";

// The recall by e-mail (ticket #94, 0128). For one Medic of a cabinet: the
// Pacienți whose last visit with them is older than the recall window get
// «E timpul pentru control», and only those who
//
//   · have an active contact consent at this cabinet (gdpr_contact);
//   · have an address to write to (message_email: theirs, or a minor's
//     Aparținător's);
//   · did not unsubscribe from this cabinet's recall (the e-mail's link);
//   · were not written to already since that last visit: one e-mail per
//     period of inactivity, not one a week;
//   · and whose Cont de pacient did not turn «Rechemare la control» off in
//     the portal (patient_notification_prefs.recall, #89).
//
// The e-mail's unsubscribe link is the existing signed token (list
// `recall`, scoped to the cabinet and the Pacient).

export const MAX_RECALL_EMAILS_PER_PHYSICIAN_RUN = 20;

export type RecallCandidate = {
  patientId: string;
  fullName: string;
  email: string;
  viaGuardian: boolean;
};

/** Who this Medic's recall writes to this week. */
export async function recallCandidates(ctx: PracticeContext, months: number): Promise<RecallCandidate[]> {
  const rows = (await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients" },
    (tx) =>
      tx.execute(sql`
        select p.id, p.full_name, p.message_email, p.guardian_email is not null as via_guardian
          from tier2.patients p
          join tier2.visits v on v.patient_id = p.id
          left join tier2.patient_recall r on r.practice_id = ${ctx.practiceId} and r.patient_id = p.id
         where v.physician_id = ${ctx.memberId}
           and v.status <> 'aborted'
           and p.message_email is not null
           and r.opted_out_at is null
           and exists (
             select 1 from tier2.consents c
              where c.patient_id = p.id
                and c.practice_id = ${ctx.practiceId}
                and c.kind = 'gdpr_contact'
                and c.revoked_at is null
           )
         group by p.id, p.full_name, p.message_email, p.guardian_email, r.emailed_at
        having max(coalesce(v.started_at, v.created_at)) < now() - (${months} || ' months')::interval
           and coalesce(r.emailed_at, '-infinity'::timestamptz) < max(coalesce(v.started_at, v.created_at))
         order by max(coalesce(v.started_at, v.created_at)) asc
         limit ${MAX_RECALL_EMAILS_PER_PHYSICIAN_RUN}
      `),
  )) as unknown as { id: string; full_name: string; message_email: string; via_guardian: boolean }[];
  if (rows.length === 0) return [];

  // «Rechemare la control» off on any account that follows the Pacient: no e-mail.
  const off = new Set<string>();
  for (const r of rows) {
    const accounts = (await runWithAuditedPracticeContext(
      ctx,
      { action: "patient_account.read", resourceTable: "tier2.patient_account_link", patientId: r.id },
      (tx) => tx.execute(sql`select tier2.patient_accounts_to_notify(${r.id}::uuid) as id`),
    )) as unknown as { id: string }[];
    if (accounts.length === 0) continue;
    const [declined] = await db1
      .select({ id: patientNotificationPrefs.clerkUserId })
      .from(patientNotificationPrefs)
      .where(and(inArray(patientNotificationPrefs.clerkUserId, accounts.map((a) => a.id)), eq(patientNotificationPrefs.recall, false)))
      .limit(1);
    if (declined) off.add(r.id);
  }
  return rows
    .filter((r) => !off.has(r.id))
    .map((r) => ({ patientId: r.id, fullName: r.full_name, email: r.message_email, viaGuardian: r.via_guardian }));
}

const base = () => (process.env.APP_URL ?? "").trim().replace(/\/$/, "");

/** The e-mail's unsubscribe page: this address, this cabinet's recall, this Pacient. */
export function recallUnsubscribeUrl(email: string, practiceId: string, patientId: string): string {
  return `${base()}/dezabonare/${unsubscribeToken(email, "recall", unsubscribeSecret(), `${practiceId}:${patientId}`)}`;
}

/** Write to this Medic's due Pacienți; each e-mail sent is remembered (emailed_at). */
export async function sendRecallEmails(
  ctx: PracticeContext,
  months: number,
  deps: { email?: PatientEmailSender; bookInPortal?: boolean } = {},
): Promise<{ emailed: number }> {
  const candidates = await recallCandidates(ctx, months);
  if (candidates.length === 0) return { emailed: 0 };
  const [practice] = await db1
    .select({ name: practices.name, phone: practices.contactPhone })
    .from(practices)
    .where(eq(practices.id, ctx.practiceId))
    .limit(1);

  let emailed = 0;
  for (const c of candidates) {
    const unsubscribeUrl = recallUnsubscribeUrl(c.email, ctx.practiceId, c.patientId);
    const mail = recallEmail({
      practiceName: practice?.name ?? "Cabinetul",
      months,
      forChild: c.viaGuardian ? c.fullName.split(" ")[0] : null,
      practicePhone: practice?.phone ?? null,
      bookUrl: deps.bookInPortal ? `${base()}/portal/programari/noua` : null,
      unsubscribeUrl,
      assetBase: process.env.APP_URL,
    });
    const sent = await (deps.email ?? sendPatientEmail)({
      kind: "recall",
      practiceId: ctx.practiceId,
      to: c.email,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      // One click from the mail client, through the same token (RFC 8058).
      headers: {
        "List-Unsubscribe": `<${unsubscribeUrl.replace("/dezabonare/", "/api/dezabonare/")}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    }).catch(() => false);
    if (!sent) continue; // not remembered: next week tries again
    await runWithAuditedPracticeContext(
      ctx,
      { action: "patient_recall.write", resourceTable: "tier2.patient_recall", patientId: c.patientId },
      (tx) =>
        tx.execute(sql`
          insert into tier2.patient_recall (practice_id, patient_id, emailed_at)
          values (${ctx.practiceId}, ${c.patientId}, now())
          on conflict (practice_id, patient_id) do update set emailed_at = excluded.emailed_at
        `),
    );
    emailed++;
  }
  return { emailed };
}

/** The unsubscribe link, honoured: this cabinet stops writing to this Pacient. */
export async function optOutOfRecall(scope: string): Promise<boolean> {
  const [practiceId, patientId, ...rest] = scope.split(":");
  const uuid = /^[0-9a-f-]{36}$/i;
  if (rest.length || !uuid.test(practiceId ?? "") || !uuid.test(patientId ?? "")) return false;
  try {
    await runWithAuditedSystemContext(
      practiceId,
      { action: "patient_recall.write", resourceTable: "tier2.patient_recall", patientId },
      (tx) =>
        tx.execute(sql`
          insert into tier2.patient_recall (practice_id, patient_id, opted_out_at)
          values (${practiceId}, ${patientId}, now())
          on conflict (practice_id, patient_id) do update set opted_out_at = coalesce(tier2.patient_recall.opted_out_at, now())
        `),
    );
  } catch (err) {
    // The Pacient's record is gone: nobody is left to write to.
    console.error("[recall] opt-out not recorded:", err instanceof Error ? err.message : err);
  }
  return true;
}

/** Any unsubscribe link, honoured: a cabinet's recall, or an Automatizări list. */
export async function honourUnsubscribe(target: { email: string; list: TokenList; scope?: string }): Promise<boolean> {
  if (target.list === "recall") return target.scope ? optOutOfRecall(target.scope) : false;
  await unsubscribe(target.email, target.list);
  return true;
}

/** The cabinet a recall token names, for the unsubscribe page. */
export async function recallPracticeName(scope: string): Promise<string | null> {
  const practiceId = scope.split(":")[0];
  if (!/^[0-9a-f-]{36}$/i.test(practiceId ?? "")) return null;
  const [row] = await db1.select({ name: practices.name }).from(practices).where(eq(practices.id, practiceId)).limit(1);
  return row?.name ?? null;
}
