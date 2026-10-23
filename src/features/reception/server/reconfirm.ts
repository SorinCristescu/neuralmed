import "server-only";

import { createHash } from "node:crypto";

import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";

import { formatAppTime } from "@/lib/datetime";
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
  // fell through to the model. These only ever fire while a staged action is
  // pending, so the plain-affirmation risk is bounded.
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

/** How long a reminder waits for its «da». */
const REMINDER_REPLY_WINDOW_MS = 48 * 3_600_000;

/**
 * A reply to a reminder (#51). An affirmative answer confirms the appointment
 * the patient was reminded of in the last 48 hours, so the no-show sweep
 * leaves it alone; the patient is told so. Anything else — a «nu», an
 * unclear reply, no recent reminder, or a follow-up from the physician sent
 * since the reminder (the «da» answers that) — returns null and the message
 * goes on its usual way.
 */
export async function handleReminderReply(params: {
  practiceId: string;
  patientPhone: string;
  body: string;
  now?: Date;
}): Promise<string | null> {
  if (classifyReconfirmReply(params.body) !== "confirm") return null;
  const now = params.now ?? new Date();
  const refs = await patientRefsForPhone(params.practiceId, params.patientPhone);
  if (refs.length === 0) return null;

  const remindedAt = sql<Date>`greatest(${appointments.reminderT24SentAt}, ${appointments.reminderT2SentAt})`;
  const [reminded] = await db1
    .select({ id: appointments.id, startsAt: appointments.startsAt, remindedAt })
    .from(appointments)
    .where(
      and(
        eq(appointments.practiceId, params.practiceId),
        inArray(appointments.patientRef, refs),
        eq(appointments.status, "booked"),
        gt(appointments.startsAt, now),
        sql`${remindedAt} >= ${new Date(now.getTime() - REMINDER_REPLY_WINDOW_MS)}`,
      ),
    )
    .orderBy(asc(appointments.startsAt))
    .limit(1);
  if (!reminded) return null;

  // A follow-up sent after the reminder is what the patient is answering.
  const laterFollowup = await runWithAuditedSystemContext(
    params.practiceId,
    { action: "followup.read", resourceTable: "tier2.followups" },
    async (tx) =>
      (await tx.execute(sql`
        select 1 from tier2.followups
        where practice_id = ${params.practiceId}
          and patient_id in (${sql.join(refs.map((r) => sql`${r}::uuid`), sql`, `)})
          and sent_at > ${new Date(reminded.remindedAt)}
        limit 1
      `)) as unknown as unknown[],
  );
  if (laterFollowup.length > 0) return null;

  const [confirmed] = await db1
    .update(appointments)
    .set({ status: "confirmed", updatedAt: new Date() })
    .where(and(eq(appointments.id, reminded.id), eq(appointments.status, "booked")))
    .returning({ startsAt: appointments.startsAt });
  if (!confirmed) return null;
  return `Vă mulțumim! Programarea de ${formatAppTime(confirmed.startsAt, "EEEE, d MMMM, 'ora' HH:mm")} este confirmată.`;
}
