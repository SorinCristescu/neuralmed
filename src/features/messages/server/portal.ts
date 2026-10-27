import "server-only";

import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import {
  runWithAuditedPatientContext,
  runWithAuditedPortalAccount,
  type PatientPortalContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import { cleanMessage, type MessageAuthor, type ThreadMessage } from "@/features/messages/messages";
import { pushToReception } from "@/features/messages/server/inbox";
import type { PushSender } from "@/features/notifications/server/push";
import { listPortalFamily, type PortalPerson } from "@/features/portal/server/practices";

// The portal's side of the Mesaje (ticket #90): one thread per Pacient of the
// account and Cabinet that Pacient attends. Every read and write runs in the
// account's own context (0125): an account sees and writes only the threads
// of its own Pacienți, with their own cabinets, and only as itself.

export type PortalThread = {
  patientId: string;
  personName: string;
  relation: PortalPerson["relation"];
  practiceId: string;
  practiceName: string;
  last: { author: MessageAuthor; body: string; createdAt: string } | null;
  /** The Recepție's Mesaje the account has not read yet. */
  unread: number;
};

export type PortalThreadDetail = {
  practice: { id: string; name: string };
  person: { id: string; fullName: string; relation: PortalPerson["relation"] };
  messages: ThreadMessage[];
  /** The Recepție's Mesaje not read yet. */
  unread: number;
};

type Summary = { patient_id: string; practice_id: string; unread: number; author: MessageAuthor; body: string; created_at: Date | string };

/** Every thread the account can write in: each Pacient with each of their cabinets, the newest first. */
export async function listPortalThreads(ctx: PatientPortalContext): Promise<PortalThread[]> {
  const family = await listPortalFamily(ctx);
  if (family.length === 0) return [];
  const rows =
    (await runWithAuditedPortalAccount(ctx, { action: "patient_message.read", resourceTable: "tier2.patient_messages" }, (tx) =>
      tx.execute(sql`
        with t as (
          select patient_id, practice_id,
                 count(*) filter (where author = 'practice' and read_at is null)::int as unread
            from tier2.patient_messages
           group by patient_id, practice_id
        )
        select t.patient_id, t.practice_id, t.unread, m.author, m.body, m.created_at
          from t
          join lateral (
            select author, body, created_at from tier2.patient_messages m
             where m.patient_id = t.patient_id and m.practice_id = t.practice_id
             order by created_at desc
             limit 1
          ) m on true
      `),
    )) as unknown as Summary[] | null;
  const byKey = new Map((rows ?? []).map((r) => [`${r.patient_id}:${r.practice_id}`, r]));

  const threads = family.flatMap((person) =>
    person.practices.map((practice): PortalThread => {
      const r = byKey.get(`${person.id}:${practice.id}`);
      return {
        patientId: person.id,
        personName: person.fullName,
        relation: person.relation,
        practiceId: practice.id,
        practiceName: practice.name,
        last: r ? { author: r.author, body: r.body, createdAt: new Date(r.created_at).toISOString() } : null,
        unread: r?.unread ?? 0,
      };
    }),
  );
  // Threads with Mesaje first, newest first; the empty ones keep the family's order.
  return threads.sort((a, b) => (b.last?.createdAt ?? "").localeCompare(a.last?.createdAt ?? ""));
}

/** How many of the Recepție's Mesaje wait, across the account: the tab's badge. */
export async function portalUnreadCount(ctx: PatientPortalContext): Promise<number> {
  const rows = (await runWithAuditedPortalAccount(ctx, { action: "patient_message.read", resourceTable: "tier2.patient_messages" }, (tx) =>
    tx.execute(sql`
      select count(*)::int as n from tier2.patient_messages where author = 'practice' and read_at is null
    `),
  )) as unknown as { n: number }[] | null;
  return rows?.[0]?.n ?? 0;
}

/** One thread, oldest first; null when the Pacient is not the account's or does not attend that cabinet. */
export async function getPortalThread(
  ctx: PatientPortalContext,
  practiceId: string,
  patientId: string,
): Promise<PortalThreadDetail | null> {
  const found = await runWithAuditedPatientContext(
    ctx,
    { action: "patient_message.read", resourceTable: "tier2.patient_messages" },
    async (tx, patient) => {
      const [at] = (await tx.execute(sql`
        select tier2.portal_patient_at_practice(${patient.id}::uuid, ${practiceId}::uuid) as ok
      `)) as unknown as { ok: boolean }[];
      if (!at?.ok) return null;
      const messages = (await tx.execute(sql`
        select id, author, body, created_at, read_at is null as unread
          from tier2.patient_messages
         where patient_id = ${patient.id} and practice_id = ${practiceId}
         order by created_at
      `)) as unknown as { id: string; author: MessageAuthor; body: string; created_at: Date | string; unread: boolean }[];
      return { patient, messages };
    },
    undefined,
    { patientId },
  );
  if (!found) return null;
  const [practice] = await db1.select({ id: practices.id, name: practices.name }).from(practices).where(eq(practices.id, practiceId)).limit(1);
  if (!practice) return null;
  return {
    practice,
    person: { id: found.patient.id, fullName: found.patient.fullName, relation: found.patient.relation },
    messages: found.messages.map((m) => ({
      id: m.id,
      author: m.author,
      body: m.body,
      createdAt: new Date(m.created_at).toISOString(),
      // The patient talks to the Recepție, not to a named person.
      authorName: m.author === "practice" ? "Recepția" : null,
    })),
    unread: found.messages.filter((m) => m.author === "practice" && m.unread).length,
  };
}

/** The account has read the Recepție's Mesaje in this thread. */
export async function markPortalThreadRead(ctx: PatientPortalContext, practiceId: string, patientId: string): Promise<void> {
  await runWithAuditedPatientContext(
    ctx,
    { action: "patient_message.write", resourceTable: "tier2.patient_messages" },
    (tx, patient) =>
      tx.execute(sql`
        update tier2.patient_messages set read_at = now()
         where patient_id = ${patient.id} and practice_id = ${practiceId}
           and author = 'practice' and read_at is null
      `),
    undefined,
    { patientId },
  );
}

export type SendResult = { ok: true } | { ok: false; error: "invalid" | "not_found" };

/**
 * The account writes to a cabinet's Recepție, about one of its Pacienți. The
 * database refuses a Pacient that is not the account's or a cabinet that
 * Pacient does not attend; the Recepție gets a push.
 */
export async function sendPortalMessage(
  ctx: PatientPortalContext,
  input: { practiceId: string; patientId: string; body: unknown },
  deps: { push?: PushSender } = {},
): Promise<SendResult> {
  const body = cleanMessage(input.body);
  if (!body) return { ok: false, error: "invalid" };
  const written = await runWithAuditedPatientContext(
    ctx,
    { action: "patient_message.write", resourceTable: "tier2.patient_messages" },
    async (tx, patient) => {
      const [at] = (await tx.execute(sql`
        select tier2.portal_patient_at_practice(${patient.id}::uuid, ${input.practiceId}::uuid) as ok
      `)) as unknown as { ok: boolean }[];
      if (!at?.ok) return false;
      await tx.execute(sql`
        insert into tier2.patient_messages (practice_id, patient_id, author, author_clerk_user_id, body)
        values (${input.practiceId}, ${patient.id}, 'patient', ${ctx.clerkUserId}, ${body})
      `);
      return true;
    },
    undefined,
    { patientId: input.patientId },
  );
  if (!written) return { ok: false, error: "not_found" };
  await pushToReception(input.practiceId, deps.push);
  return { ok: true };
}
