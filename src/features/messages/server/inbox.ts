import "server-only";

import { and, eq, inArray, or } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { canMessage } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";
import { cleanMessage, type MessageAuthor, type ThreadMessage } from "@/features/messages/messages";
import { messageReplyEmail } from "@/features/messages/reply-email";
import { filterMembersWantingPush } from "@/features/notifications/server/prefs";
import { defaultSender, sendPushToMembers, type PushSender } from "@/features/notifications/server/push";
import { sendPatientEmail, type PatientEmailSender } from "@/features/notifications/server/patient-email";
import { notifyPatient } from "@/features/portal/server/push";

// The cabinet's side of the Mesaje (ticket #90): the inbox of its Recepție
// and its Admini. The database decides who reads (0125): a physician or an
// assistant who is not an admin gets no row, whatever this code asks. The
// checks here only spare them an empty transaction and give a clear answer.

export type InboxThread = {
  patientId: string;
  patientName: string;
  last: { author: MessageAuthor; body: string; createdAt: string };
  /** The patient's Mesaje the cabinet has not read yet. */
  unread: number;
};

export type InboxThreadDetail = {
  patient: { id: string; fullName: string };
  messages: ThreadMessage[];
  /** The patient's Mesaje not read yet. */
  unread: number;
};

/** Every thread of the cabinet, the unread first, then the newest. */
export async function listInboxForContext(ctx: PracticeContext): Promise<InboxThread[]> {
  if (!canMessage(ctx)) return [];
  const rows = (await runWithAuditedPracticeContext(
    ctx,
    { action: "patient_message.read", resourceTable: "tier2.patient_messages" },
    (tx) =>
      tx.execute(sql`
        with t as (
          select patient_id,
                 count(*) filter (where author = 'patient' and read_at is null)::int as unread
            from tier2.patient_messages
           group by patient_id
        )
        select t.patient_id, t.unread, p.full_name, m.author, m.body, m.created_at
          from t
          join tier2.patients p on p.id = t.patient_id
          join lateral (
            select author, body, created_at from tier2.patient_messages m
             where m.patient_id = t.patient_id
             order by created_at desc
             limit 1
          ) m on true
         order by (t.unread > 0) desc, m.created_at desc
      `),
  )) as unknown as {
    patient_id: string;
    unread: number;
    full_name: string;
    author: MessageAuthor;
    body: string;
    created_at: Date | string;
  }[];
  return rows.map((r) => ({
    patientId: r.patient_id,
    patientName: r.full_name,
    unread: r.unread,
    last: { author: r.author, body: r.body, createdAt: new Date(r.created_at).toISOString() },
  }));
}

/** One thread, oldest first; null when the member does not read Mesaje or the Pacient is not the cabinet's. */
export async function getThreadForContext(ctx: PracticeContext, patientId: string): Promise<InboxThreadDetail | null> {
  if (!canMessage(ctx)) return null;
  const found = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient_message.read", resourceTable: "tier2.patient_messages", patientId },
    async (tx) => {
      const [patient] = (await tx.execute(sql`
        select id, full_name from tier2.patients where id = ${patientId} and tier2.patient_visible(id)
      `)) as unknown as { id: string; full_name: string }[];
      if (!patient) return null;
      const messages = (await tx.execute(sql`
        select id, author, body, created_at, author_member_id, read_at is null as unread
          from tier2.patient_messages
         where patient_id = ${patientId}
         order by created_at
      `)) as unknown as {
        id: string;
        author: MessageAuthor;
        body: string;
        created_at: Date | string;
        author_member_id: string | null;
        unread: boolean;
      }[];
      return { patient, messages };
    },
  );
  if (!found) return null;

  const memberIds = [...new Set(found.messages.flatMap((m) => (m.author_member_id ? [m.author_member_id] : [])))];
  const names = memberIds.length
    ? new Map(
        (await db1.select({ id: members.id, name: members.displayName }).from(members).where(inArray(members.id, memberIds))).map(
          (m) => [m.id, m.name],
        ),
      )
    : new Map<string, string>();
  return {
    patient: { id: found.patient.id, fullName: found.patient.full_name },
    messages: found.messages.map((m) => ({
      id: m.id,
      author: m.author,
      body: m.body,
      createdAt: new Date(m.created_at).toISOString(),
      authorName: m.author_member_id ? (names.get(m.author_member_id) ?? null) : null,
    })),
    unread: found.messages.filter((m) => m.author === "patient" && m.unread).length,
  };
}

/** The Recepție has read the patient's Mesaje in this thread. */
export async function markThreadReadForContext(ctx: PracticeContext, patientId: string): Promise<void> {
  if (!canMessage(ctx)) return;
  await runWithAuditedPracticeContext(
    ctx,
    { action: "patient_message.write", resourceTable: "tier2.patient_messages", patientId },
    (tx) =>
      tx.execute(sql`
        update tier2.patient_messages set read_at = now()
         where patient_id = ${patientId} and author = 'patient' and read_at is null
      `),
  );
}

export type ReplyDeps = { email?: PatientEmailSender; push?: PushSender };
export type ReplyResult = { ok: true; emailed: boolean } | { ok: false; error: "forbidden" | "invalid" | "not_found" };

/**
 * The Recepție answers. The patient's Mesaje count as read, every device of
 * the accounts that see the Pacient gets a push, and an e-mail says there is
 * an answer, but only when the patient had read everything before it: three
 * answers in a row make one e-mail, not three.
 */
export async function replyForContext(
  ctx: PracticeContext,
  input: { patientId: string; body: unknown },
  deps: ReplyDeps = {},
): Promise<ReplyResult> {
  if (!canMessage(ctx)) return { ok: false, error: "forbidden" };
  const body = cleanMessage(input.body);
  if (!body) return { ok: false, error: "invalid" };
  const { patientId } = input;

  const written = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient_message.write", resourceTable: "tier2.patient_messages", patientId },
    async (tx) => {
      const [patient] = (await tx.execute(sql`
        select full_name, message_email, guardian_email is not null as via_guardian
          from tier2.patients where id = ${patientId} and tier2.patient_visible(id)
      `)) as unknown as { full_name: string; message_email: string | null; via_guardian: boolean }[];
      if (!patient) return null;
      const [waiting] = (await tx.execute(sql`
        select count(*)::int as n from tier2.patient_messages
         where patient_id = ${patientId} and author = 'practice' and read_at is null
      `)) as unknown as { n: number }[];
      await tx.execute(sql`
        insert into tier2.patient_messages (practice_id, patient_id, author, author_member_id, body)
        values (${ctx.practiceId}, ${patientId}, 'practice', ${ctx.memberId}, ${body})
      `);
      await tx.execute(sql`
        update tier2.patient_messages set read_at = now()
         where patient_id = ${patientId} and author = 'patient' and read_at is null
      `);
      return { patient, firstUnread: waiting.n === 0 };
    },
  );
  if (!written) return { ok: false, error: "not_found" };

  const [practice] = await db1.select({ name: practices.name }).from(practices).where(eq(practices.id, ctx.practiceId)).limit(1);
  const practiceName = practice?.name ?? "Cabinetul";
  const path = threadPath(ctx.practiceId, patientId);

  await notifyPatient(
    {
      practiceId: ctx.practiceId,
      patientId,
      payload: { title: "Mesaj nou", body: `${practiceName}: Recepția v-a răspuns.`, url: path, tag: `message-${ctx.practiceId}-${patientId}` },
    },
    deps.push ?? defaultSender,
  );

  let emailed = false;
  const to = written.patient.message_email;
  if (written.firstUnread && to) {
    const base = (process.env.APP_URL ?? "").trim().replace(/\/$/, "");
    const mail = messageReplyEmail({
      practiceName,
      forChild: written.patient.via_guardian ? written.patient.full_name.split(" ")[0] : null,
      threadUrl: `${base}${path}`,
      assetBase: process.env.APP_URL,
    });
    emailed = await (deps.email ?? sendPatientEmail)({
      kind: "message_reply",
      practiceId: ctx.practiceId,
      to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    }).catch(() => false);
  }
  return { ok: true, emailed };
}

/** The thread in the portal. */
export function threadPath(practiceId: string, patientId: string): string {
  return `/portal/mesaje/${practiceId}/${patientId}`;
}

/**
 * A patient wrote: the cabinet's Recepție and Admini who keep push on for
 * Mesaje get a content-minimal push. Best-effort, never throws.
 */
export async function pushToReception(practiceId: string, sender: PushSender = defaultSender): Promise<{ sent: number }> {
  try {
    const rows = await db1
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.practiceId, practiceId), or(eq(members.role, "receptionist"), eq(members.isAdmin, true))));
    const wanted = await filterMembersWantingPush(
      rows.map((r) => r.id),
      "patient_message",
    );
    return await sendPushToMembers(
      wanted,
      { title: "NeuralMed", body: "Aveți un mesaj nou de la un pacient.", url: "/mesaje", tag: "patient-message" },
      sender,
    );
  } catch (err) {
    console.error("[messages] reception push failed:", err instanceof Error ? err.message : err);
    return { sent: 0 };
  }
}
