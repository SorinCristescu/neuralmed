import "server-only";

import { createHash } from "node:crypto";

import { and, eq, gt, inArray, sql } from "drizzle-orm";

import { formatAppTime } from "@/lib/datetime";
import { childToName } from "@/features/patients/server/messageSubject";
import { phoneVariants } from "@/lib/phone";
import { db1 } from "@/lib/db/tier1/client";
import { appointments } from "@/lib/db/tier1/schema";
import { runWithAuditedSystemContext } from "@/lib/db/session";

// Reconfirmation (brief §4.2). Closes a real gap: before this, NOTHING in the
// codebase ever moved an appointment out of 'booked' except cancellation, so
// `confirmed` and `no_show` were statuses the schema allowed and no code ever
// wrote. Reports aggregating on them read zero forever.
//
// A reconfirmation is not a calendar WRITE in the Invariant #3 sense — it
// changes no time, doctor or patient, only records that the patient said they
// are coming — so it does not need the stage/commit gate. Cancelling or
// moving from a reminder reply still does.

const POSITIVE = [
  "da",
  "dda",
  "confirm",
  "confirmat",
  "sigur",
  "desigur",
  "ok",
  "okay",
  "vin",
  "voi veni",
  "particip",
  "ramane",
  "ramâne",
  // Live 2026-07-28: the patient answered the read-back with "Corect." and
  // fell through to the model. classifyReconfirmReply only runs while a
  // staged action is pending, so the plain-affirmation risk is bounded; the
  // reminder path uses the stricter isPlainConfirmation.
  "corect",
  "e corect",
  "este corect",
  "exact",
  "perfect",
  "asa este",
  "așa este",
];

const NEGATIVE = ["nu", "nu pot", "nu vin", "anulez", "anuleaza", "reprogramez"];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type ReconfirmIntent = "confirm" | "decline" | "unclear";

/**
 * Classify a reminder reply deterministically. Deliberately conservative:
 * anything that is not clearly yes/no is `unclear` and goes to the agent,
 * because silently marking a patient confirmed on an ambiguous reply is a
 * no-show waiting to happen.
 */
export function classifyReconfirmReply(text: string): ReconfirmIntent {
  const t = normalize(text);
  if (!t) return "unclear";
  // Check negatives FIRST: "nu vin" contains "vin".
  if (NEGATIVE.some((n) => t === n || t.startsWith(`${n} `))) return "decline";
  if (POSITIVE.some((p) => t === p || t.startsWith(`${p} `))) return "confirm";
  return "unclear";
}

/** The patient records this phone belongs to (any spelling of the number). */
async function patientRefsForPhone(practiceId: string, patientPhone: string): Promise<string[]> {
  // Match on phone_hash, not phone, and NOT on a practice column:
  // tier2.patients has no practice_id (it is `created_by_practice_id`).
  // Practice scoping is applied on the appointments side.
  const hashes = phoneVariants(patientPhone).map((v) => createHash("sha256").update(v).digest("hex"));
  const refs = await runWithAuditedSystemContext(
    practiceId,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) =>
      (await tx.execute(sql`
        select id from tier2.patients
        where phone_hash in (${sql.join(
          hashes.map((h) => sql`${h}`),
          sql`, `,
        )})
      `)) as unknown as { id: string }[],
  );
  return refs.map((r) => r.id);
}

/**
 * A reply that is ONLY a confirmation (#51): every word is a plain yes or a
 * courtesy — «Da», «Da, vin», «Ok, mulțumesc». «Da, dar vreau să mut ora»
 * is not: it goes to the agent whole. Stricter than classifyReconfirmReply,
 * which reads the start of a reply while a staged action is pending.
 */
const YES = new Set(["da", "dda", "confirm", "confirmat", "confirmam", "ok", "okay", "vin", "venim", "sigur", "desigur", "particip"]);
const COURTESY = new Set(["multumesc", "multumim", "mersi", "bine", "voi", "veni", "perfect", "va", "rog", "si", "eu", "noi"]);

export function isPlainConfirmation(text: string): boolean {
  const words = normalize(text).split(" ").filter(Boolean);
  if (words.length === 0 || words.length > 6) return false;
  return words.some((w) => YES.has(w)) && words.every((w) => YES.has(w) || COURTESY.has(w));
}

/** How long a reminder waits for its «da» (defensive: both reminders go out within a day of the visit). */
const REMINDER_REPLY_WINDOW_MS = 48 * 3_600_000;
/** How far the reminder's line in the thread may sit from its sent-stamp. */
const THREAD_MATCH_MS = 10 * 60_000;

type ThreadMessage = { role: string; body?: string; ts?: string };

/**
 * A reply to a reminder (#51). A plain «da» confirms the appointment the
 * patient was just reminded of, so the no-show sweep leaves it alone; the
 * patient is told so. All of these must hold, otherwise null and the message
 * goes on its usual way (the agent, a follow-up):
 *   · the whole reply is a confirmation (isPlainConfirmation);
 *   · the last thing the cabinet sent in this conversation, before this
 *     reply, is that reminder — a «da» to the agent's question, or to a
 *     follow-up, is not a «da» to the reminder;
 *   · exactly one appointment on this phone was reminded and is still open
 *     (a family on one number: the agent asks whose).
 */
export async function handleReminderReply(params: {
  practiceId: string;
  conversationId: string;
  patientPhone: string;
  body: string;
  now?: Date;
}): Promise<string | null> {
  if (!isPlainConfirmation(params.body)) return null;
  const now = params.now ?? new Date();
  const refs = await patientRefsForPhone(params.practiceId, params.patientPhone);
  if (refs.length === 0) return null;

  const remindedAt = sql<Date>`greatest(${appointments.reminderT24SentAt}, ${appointments.reminderT2SentAt})`;
  const reminded = await db1
    .select({ id: appointments.id, startsAt: appointments.startsAt, patientRef: appointments.patientRef, remindedAt })
    .from(appointments)
    .where(
      and(
        eq(appointments.practiceId, params.practiceId),
        inArray(appointments.patientRef, refs),
        eq(appointments.status, "booked"),
        gt(appointments.startsAt, now),
        sql`${remindedAt} >= ${new Date(now.getTime() - REMINDER_REPLY_WINDOW_MS).toISOString()}::timestamptz`,
      ),
    );
  if (reminded.length !== 1) return null;
  const [target] = reminded;

  // The message just before this reply must be that reminder, delivered
  // before the patient answered (a reminder flushed from the queue by this
  // very reply sits after it, and does not count).
  const [thread] = await runWithAuditedSystemContext(
    params.practiceId,
    { action: "conversation.read", resourceTable: "tier2.conversations" },
    async (tx) =>
      (await tx.execute(sql`
        select messages from tier2.conversations
        where id = ${params.conversationId} and practice_id = ${params.practiceId}
      `)) as unknown as { messages: ThreadMessage[] }[],
  );
  const messages = thread?.messages ?? [];
  const reply = messages.map((m) => m.role).lastIndexOf("patient");
  const before = reply > 0 ? messages[reply - 1] : null;
  const sentAt = new Date(target.remindedAt).getTime();
  if (
    !before ||
    before.role !== "agent" ||
    !before.ts ||
    Math.abs(new Date(before.ts).getTime() - sentAt) > THREAD_MATCH_MS
  ) {
    return null;
  }

  const [confirmed] = await db1
    .update(appointments)
    .set({ status: "confirmed", updatedAt: new Date() })
    .where(and(eq(appointments.id, target.id), eq(appointments.status, "booked")))
    .returning({ startsAt: appointments.startsAt });
  if (!confirmed) return null;
  const child = target.patientRef ? await childToName(params.practiceId, target.patientRef) : null;
  const when = formatAppTime(confirmed.startsAt, "EEEE, d MMMM, 'ora' HH:mm");
  return `Vă mulțumim! Programarea${child ? ` pentru ${child}` : ""} de ${when} este confirmată.`;
}
