import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";

import {
  bookAppointmentForContext,
  type BookingDependent,
  cancelAppointmentForContext,
  rescheduleAppointmentForContext,
} from "@/features/schedule/server/appointments";
import type { PatientEmailSender } from "@/features/notifications/server/patient-email";
import { hashCaller } from "@/features/reception/server/telephony";
import { stampSessionOutcome } from "@/features/reception/server/sessionLog";
import type { PracticeContext } from "@/lib/auth/context";
import { APP_TIMEZONE } from "@/lib/datetime";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { stagedAction } from "@/lib/db/tier1/schema";

// Staged calendar writes (brief §4.1, Invariant #3: "reads are free, writes
// are gated").
//
// WHY THIS EXISTS AS A TABLE rather than prompt discipline: with one-step
// write tools, the only thing standing between a patient and an unwanted
// booking is the model choosing to read the summary back first. That is a
// policy, not a guarantee. Here the model CANNOT write in one step — it
// stages, the staged row holds the exact values, we read the summary back,
// and only an explicit confirmation commits those same values.
//
// Three properties the split buys, none of which prompt text can:
//   * the committed values are the ones the patient heard — the model cannot
//     substitute a different slot between read-back and commit;
//   * a staged action is bound to the caller's phone hash, so it can never be
//     committed from another conversation;
//   * `summary` is the audit record of what was actually agreed to.

/** A staged action dies with the conversation — it is not a booking hold. */
const STAGE_TTL_MINUTES = 30;

export type StageKind = "booking" | "reschedule" | "cancellation";

export type BookingPayload = {
  visitTypeId: string;
  physicianId: string;
  startsAt: string;
  patientName: string;
  /** Set only after server-side returning-patient verification (agent.ts):
   *  commit books against this existing record instead of a fresh stub. */
  linkPatientId?: string;
  /** Booked by someone else (a parent, a son). The details that identify the
   *  patient (birth date, caller) stay in the tier2 conversation, not here. */
  forOther?: true;
  /** Records a returning patient claimed but could not be verified as:
   *  the new record is flagged Posibil duplicat against them (opaque ids). */
  possibleDuplicateOf?: string[];
};
export type ReschedulePayload = { appointmentId: string; startsAt: string };
export type CancellationPayload = { appointmentId: string; reason?: string };

export type StagedSummary = {
  stagedId: string;
  summary: string;
  /** Always false here — nothing is written by staging, by construction. */
  committed: false;
};

const dtf = new Intl.DateTimeFormat("ro-RO", {
  timeZone: APP_TIMEZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : dtf.format(d);
}

// Fixed read-back phrasings (brief §5.3). Deliberately templated, not
// model-authored: the sentence the patient agrees to must be predictable and
// identical every time, and it is what we store as the audit record.
export function bookingSummary(p: {
  patientName: string;
  visitTypeName: string;
  physicianName: string;
  startsAt: string;
  /** Someone else's appointment: the read-back says whose it is. */
  forOther?: boolean;
}): string {
  if (p.forOther) {
    return `Deci: pentru ${p.patientName}, ${p.visitTypeName}, cu ${p.physicianName}, ${formatWhen(p.startsAt)}. Confirmați?`;
  }
  // The PATIENT NAME is part of the sentence being agreed to. A live call
  // booked under an invented "John Smith" and the old name-less read-back
  // gave the caller nothing to object to — the wrong name sailed through
  // confirmation unheard.
  //
  // Name, visit type, PHYSICIAN, date and hour:minutes. The physician was
  // deliberately excluded (product decision, 2026-07-28) on the grounds that
  // it was known from the conversation and every extra fact invites the model
  // to re-explain. Reversed 2026-08-19: the booking flow now asks the patient
  // to CHOOSE a doctor, so the doctor is part of what they are consenting to —
  // and a choice the patient makes is a choice they must be able to hear back
  // and correct. The re-explain risk is handled in the prompt instead (P8:
  // read once, add no second question).
  return `Deci: ${p.patientName}, ${p.visitTypeName}, cu ${p.physicianName}, ${formatWhen(p.startsAt)}. Confirmați?`;
}

export function rescheduleSummary(p: { oldStartsAt: string; startsAt: string }): string {
  return `Mut programarea de la ${formatWhen(p.oldStartsAt)} la ${formatWhen(p.startsAt)}. Confirmați?`;
}

export function cancellationSummary(p: {
  physicianName: string;
  startsAt: string;
}): string {
  return `Anulez programarea ${p.physicianName}, ${formatWhen(p.startsAt)}. Sunteți sigur?`;
}

export async function stageAction(params: {
  practiceId: string;
  sessionId: string | null;
  patientPhone: string;
  kind: StageKind;
  payload: BookingPayload | ReschedulePayload | CancellationPayload;
  summary: string;
}): Promise<StagedSummary> {
  const [row] = await db1
    .insert(stagedAction)
    .values({
      practiceId: params.practiceId,
      sessionId: params.sessionId,
      kind: params.kind,
      payload: params.payload,
      summary: params.summary,
      patientPhoneHash: hashCaller(params.patientPhone),
      expiresAt: new Date(Date.now() + STAGE_TTL_MINUTES * 60_000),
    })
    .returning({ id: stagedAction.id });
  return { stagedId: row.id, summary: params.summary, committed: false };
}

export type CommitResult =
  | {
      ok: true;
      kind: StageKind;
      appointmentId: string | null;
      summary: string;
      /** A booking only: the confirmation e-mail left (ticket #69), so the patient may be told so. */
      confirmationEmailed?: boolean;
      /** A booking only: it registered the patient, so a new Fișă (ticket #76). */
      patientCreated?: boolean;
      /**
       * A booking only: the address dictated for it was not recorded (an
       * existing Fișă without an email), so Recepția confirms it (#76).
       */
      emailToConfirm?: boolean;
    }
  | { ok: false; error: string };

/** The Fișă already holds an email (a dictated one is never written over it). */
async function hasEmailOnFile(ctx: PracticeContext, patientId: string): Promise<boolean> {
  const [row] = (await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients", patientId },
    (tx) =>
      tx.execute(sql`
        select nullif(btrim(email), '') is not null as has_email from tier2.patients where id = ${patientId}
      `),
  )) as unknown as { has_email: boolean }[];
  return row?.has_email === true;
}

/**
 * Commit a staged action. Refuses unless the caller explicitly passes
 * patientConfirmed — the model cannot commit by omission — and unless the
 * staged row still belongs to this caller and has not already been used.
 */
export async function commitStagedAction(params: {
  ctx: PracticeContext;
  patientPhone: string;
  stagedId: string;
  patientConfirmed: boolean;
  /** Which channel this conversation runs on — recorded on the appointment. */
  channel?: "whatsapp" | "phone_ai";
  /** forOther bookings: what the conversation knows about the patient. */
  dependent?: BookingDependent;
  /** The address the caller gave for this booking (ticket #76). */
  patientEmail?: string;
  /** Where the confirmation, move or cancellation e-mail goes; tests pass a mailbox. */
  email?: PatientEmailSender;
}): Promise<CommitResult> {
  if (!params.patientConfirmed) {
    return {
      ok: false,
      error:
        "Confirmarea pacientului lipsește — citiți rezumatul și cereți un „da” explicit înainte de a confirma.",
    };
  }

  // G10 write rate limit: more than a few committed calendar writes from one
  // caller in an hour is not a patient managing their appointments, it is
  // abuse or a loop — hand the caller to a human instead of executing.
  // Deterministic and server-side; the prompt never gets a vote.
  const WRITE_LIMIT_PER_HOUR = 3;
  const [recent] = (await db1
    .select({ count: sql<number>`count(*)::int` })
    .from(stagedAction)
    .where(
      and(
        eq(stagedAction.practiceId, params.ctx.practiceId),
        eq(stagedAction.patientPhoneHash, hashCaller(params.patientPhone)),
        sql`${stagedAction.committedAt} > now() - interval '1 hour'`,
      ),
    )) as { count: number }[];
  if ((recent?.count ?? 0) >= WRITE_LIMIT_PER_HOUR) {
    return {
      ok: false,
      error:
        "Pentru siguranță, alte modificări în această oră se fac doar cu un " +
        "coleg de la recepție — anunțați pacientul și apelați handoff.",
    };
  }

  // Claim the row FIRST: a single conditional update makes double-commit
  // impossible even if the model calls commit twice (or two turns race),
  // which matters because the side effect is a real appointment.
  const claimed = (await db1
    .update(stagedAction)
    .set({ committedAt: new Date() })
    .where(
      and(
        eq(stagedAction.id, params.stagedId),
        eq(stagedAction.practiceId, params.ctx.practiceId),
        eq(stagedAction.patientPhoneHash, hashCaller(params.patientPhone)),
        isNull(stagedAction.committedAt),
        sql`${stagedAction.expiresAt} > now()`,
      ),
    )
    .returning({
      id: stagedAction.id,
      kind: stagedAction.kind,
      payload: stagedAction.payload,
      summary: stagedAction.summary,
      sessionId: stagedAction.sessionId,
    })) as {
    id: string;
    kind: StageKind;
    payload: Record<string, unknown>;
    summary: string;
    sessionId: string | null;
  }[];

  if (claimed.length === 0) {
    return {
      ok: false,
      error:
        "Acțiunea nu mai este validă (a expirat sau a fost deja confirmată). Reluați pașii.",
    };
  }
  const row = claimed[0];

  const release = async () => {
    // The write failed, so the claim must not stand — otherwise a retry
    // would be refused as "already confirmed" and the patient would be told
    // something happened that did not.
    await db1
      .update(stagedAction)
      .set({ committedAt: null })
      .where(eq(stagedAction.id, row.id));
  };

  // Session outcome, best-effort: the appointment is the durable record, the
  // session row is telemetry — a stamp failure must never unwind a commit.
  const stampOutcome = async (
    outcome: "booked" | "rescheduled" | "cancelled",
    appointmentId: string | null,
  ) => {
    if (!row.sessionId) return;
    try {
      await stampSessionOutcome({ sessionId: row.sessionId, outcome, appointmentId });
    } catch (err) {
      console.warn(
        "[staging] session outcome stamp failed:",
        err instanceof Error ? err.message : err,
      );
    }
  };

  try {
    if (row.kind === "booking") {
      const p = row.payload as unknown as BookingPayload;
      const result = await bookAppointmentForContext(params.ctx, {
        visitTypeId: p.visitTypeId,
        physicianId: p.physicianId,
        startsAt: p.startsAt,
        // The phone is NEVER model-supplied — it is the channel identity.
        patient: {
          name: p.patientName,
          phone: params.patientPhone,
          email: params.patientEmail ?? null,
          verifiedPatientId: p.linkPatientId,
          // Potrivirea pacientului by phone AND the confirmed name; unsure,
          // the AI makes a new record rather than guess (spec #1, D2).
          whenUnsure: "create",
          possibleDuplicateOf: p.possibleDuplicateOf,
          ...(p.forOther
            ? { dateOfBirth: params.dependent?.dateOfBirth, guardian: params.dependent?.guardian }
            : {}),
        },
        channel: params.channel ?? "whatsapp",
      }, { email: params.email });
      if (!("ok" in result) || !result.ok) {
        await release();
        return { ok: false, error: result.error.message };
      }
      await db1
        .update(stagedAction)
        .set({ appointmentId: result.appointmentId })
        .where(eq(stagedAction.id, row.id));
      await stampOutcome("booked", result.appointmentId);
      const patientCreated = result.patientCreated === true;
      return {
        ok: true,
        kind: "booking",
        appointmentId: result.appointmentId,
        summary: row.summary,
        confirmationEmailed: result.confirmationEmailed ?? false,
        patientCreated,
        emailToConfirm:
          Boolean(params.patientEmail) && !patientCreated && !(await hasEmailOnFile(params.ctx, result.patientId)),
      };
    }

    if (row.kind === "reschedule") {
      const p = row.payload as unknown as ReschedulePayload;
      const result = await rescheduleAppointmentForContext(params.ctx, {
        appointmentId: p.appointmentId,
        startsAt: p.startsAt,
      }, { email: params.email });
      if (!("ok" in result) || !result.ok) {
        await release();
        return { ok: false, error: result.error.message };
      }
      await db1
        .update(stagedAction)
        .set({ appointmentId: p.appointmentId })
        .where(eq(stagedAction.id, row.id));
      await stampOutcome("rescheduled", p.appointmentId);
      return {
        ok: true,
        kind: "reschedule",
        appointmentId: p.appointmentId,
        summary: row.summary,
      };
    }

    const p = row.payload as unknown as CancellationPayload;
    const result = await cancelAppointmentForContext(params.ctx, {
      appointmentId: p.appointmentId,
    }, { email: params.email });
    if (!("ok" in result) || !result.ok) {
      await release();
      return { ok: false, error: result.error.message };
    }
    await stampOutcome("cancelled", p.appointmentId);
    return { ok: true, kind: "cancellation", appointmentId: p.appointmentId, summary: row.summary };
  } catch (err) {
    await release();
    throw err;
  }
}
