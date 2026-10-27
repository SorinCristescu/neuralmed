import "server-only";

import { eq, sql } from "drizzle-orm";

import { sendPatientEmail, type PatientEmailSender } from "@/features/notifications/server/patient-email";
import { defaultSender, type PushSender } from "@/features/notifications/server/push";
import { patientAccountsEnabled } from "@/features/portal/patient-accounts";
import { recordNewsEmail, type RecordNewsKind } from "@/features/portal/record-news-email";
import { notifyPatient } from "@/features/portal/server/push";
import { inngest } from "@/inngest/client";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Something new in a Pacient's Fișa (ticket #91): a document the cabinet
// issued, lab results a Medic confirmed, or a Notă de la medic (#92). The patient learns it by e-mail
// (which they cannot turn off) and by push on every device of the accounts
// that see them. Never a Dată clinică: not the title, not the test, not a value.
//
// The event goes through Inngest with a debounce (announce-record-news.ts): a
// Medic confirming twenty values, or issuing a letter and a referral one after
// the other, makes ONE e-mail of each kind, a few minutes after the last.
// Off unless PATIENT_ACCOUNTS_ENABLED=1: without accounts there is no portal
// to lead to.

export const RECORD_NEWS_EVENT = "patient/record.news";
export type RecordNews = { practiceId: string; patientId: string; kind: RecordNewsKind };

/** Ask for the announcement in the background. Best-effort: issuing or confirming never waits on it. */
export async function requestRecordNews(news: RecordNews): Promise<void> {
  if (!patientAccountsEnabled()) return;
  try {
    await inngest.send({ name: RECORD_NEWS_EVENT, data: news });
  } catch (err) {
    console.error("[record news] request failed:", err instanceof Error ? err.message : err);
  }
}

/** The person's Fișa in the portal. */
export const recordPath = (patientId: string) => `/portal/persoana/${patientId}?parte=fisa`;

const PUSH: Record<RecordNewsKind, { title: string; body: (practice: string) => string }> = {
  document: { title: "Document nou", body: (p) => `${p}: aveți un document nou în portal.` },
  lab: { title: "Rezultate noi", body: (p) => `${p}: aveți rezultate noi de analize în portal.` },
  note: { title: "Notă de la medic", body: (p) => `${p}: aveți o notă nouă de la medic în portal.` },
};

const EMAIL_KIND = { document: "document_new", lab: "lab_results_new", note: "physician_note" } as const;

export type RecordNewsOutcome = { emailed: boolean; pushed: number };

export async function announceRecordNews(
  news: RecordNews,
  deps: { email?: PatientEmailSender; push?: PushSender } = {},
): Promise<RecordNewsOutcome> {
  const [patient] = (await runWithAuditedSystemContext(
    news.practiceId,
    { action: "patient.read", resourceTable: "tier2.patients", resourceId: news.patientId, patientId: news.patientId },
    (tx) =>
      tx.execute(sql`
        select full_name, message_email, guardian_email is not null as via_guardian
          from tier2.patients where id = ${news.patientId}
      `),
  )) as unknown as { full_name: string; message_email: string | null; via_guardian: boolean }[];
  if (!patient) return { emailed: false, pushed: 0 };

  const [practice] = await db1.select({ name: practices.name }).from(practices).where(eq(practices.id, news.practiceId)).limit(1);
  const practiceName = practice?.name ?? "Cabinetul";
  const path = recordPath(news.patientId);

  const { sent } = await notifyPatient(
    {
      practiceId: news.practiceId,
      patientId: news.patientId,
      payload: { title: PUSH[news.kind].title, body: PUSH[news.kind].body(practiceName), url: path, tag: `record-${news.kind}-${news.patientId}` },
    },
    deps.push ?? defaultSender,
  );

  let emailed = false;
  if (patient.message_email) {
    const base = (process.env.APP_URL ?? "").trim().replace(/\/$/, "");
    const mail = recordNewsEmail({
      kind: news.kind,
      practiceName,
      forChild: patient.via_guardian ? patient.full_name.split(" ")[0] : null,
      recordUrl: `${base}${path}`,
      assetBase: process.env.APP_URL,
    });
    emailed = await (deps.email ?? sendPatientEmail)({
      kind: EMAIL_KIND[news.kind],
      practiceId: news.practiceId,
      to: patient.message_email,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    }).catch(() => false);
  }
  return { emailed, pushed: sent };
}
