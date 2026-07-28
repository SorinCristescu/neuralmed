import "server-only";

import { createHash } from "node:crypto";

import { and, eq, gt, inArray, sql } from "drizzle-orm";

import { roPhoneVariants } from "@/features/schedule/server/appointments";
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

/**
 * Mark the patient's next upcoming appointment confirmed. Returns the
 * appointment id, or null when there is nothing to confirm.
 */
export async function reconfirmNextAppointment(params: {
  practiceId: string;
  patientPhone: string;
}): Promise<string | null> {
  // Match on phone_hash, not phone, and NOT on a practice column:
  // tier2.patients has no practice_id (it is `created_by_practice_id`, and a
  // patient is deliberately shareable across practices). Practice scoping is
  // applied on the appointments side below — same shape as
  // upcomingAppointmentsForPhone in agent.ts.
  const hashes = roPhoneVariants(params.patientPhone).map((v) =>
    createHash("sha256").update(v).digest("hex"),
  );
  const refs = await runWithAuditedSystemContext(
    params.practiceId,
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
  if (refs.length === 0) return null;

  const [row] = await db1
    .update(appointments)
    .set({ status: "confirmed", updatedAt: new Date() })
    .where(
      and(
        eq(appointments.practiceId, params.practiceId),
        inArray(
          appointments.patientRef,
          refs.map((r) => r.id),
        ),
        // Only a future, still-open appointment can be confirmed.
        eq(appointments.status, "booked"),
        gt(appointments.startsAt, new Date()),
      ),
    )
    .returning({ id: appointments.id });
  return row?.id ?? null;
}
