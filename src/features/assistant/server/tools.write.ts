import "server-only";

import { and, eq, gte, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

import {
  resolveOwnPatient,
  type AmbiguousCandidate,
  type PatientRef,
} from "@/features/assistant/server/tools.read";
import { cleanNote, NOTES_OFF_RO } from "@/features/physician-notes/notes";
import { patientAccountsEnabled } from "@/features/portal/patient-accounts";
import type { PracticeContext } from "@/lib/auth/context";
import { appDayKey, appDayOf, appDayStart } from "@/lib/datetime";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, visitTypes } from "@/lib/db/tier1/schema";
import { parseModelInstant } from "@/lib/modelInstant";

// Assistant write tools (TASK-103, spec §3.2/§4): every tool returns a
// PROPOSAL and writes NOTHING — the 🔴 confirmation card commits through
// confirmActions.ts on an explicit click, reusing the schedule/reception
// commit engines. The one clinical write it can PROPOSE is a Notă de la medic
// (#92): the Medic reads the text on the card and sends it, or not.

export type Proposal =
  | {
      kind: "booking";
      visitTypeId: string;
      visitTypeName: string;
      startsAtIso: string;
      patientId: string;
      patientName: string;
      patientPhone: string;
      summary: string;
    }
  | {
      kind: "reschedule";
      appointmentId: string;
      startsAtIso: string;
      patientName: string;
      summary: string;
    }
  | {
      kind: "cancellation";
      appointmentId: string;
      patientName: string;
      summary: string;
    }
  | {
      kind: "physician_note";
      patientId: string;
      patientName: string;
      /** The text the patient will read, exactly. */
      body: string;
      summary: string;
    }
;

export type ProposeResult =
  | { ok: true; proposal: Proposal }
  // RO — the model relays it. Several namesakes come back as candidates with
  // their id: the doctor picks one, the model proposes again with patientId.
  | { ok: false; reason: string; candidates?: AmbiguousCandidate[] };

const dateRo = (iso: string) =>
  new Date(iso).toLocaleString("ro-RO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Bucharest",
  });

// One own patient or a refusal the model can relay (never guess). Namesakes
// come back with their ids, so the next call names exactly one (#96).
async function resolveOnePatient(
  ctx: PracticeContext,
  ref: PatientRef,
): Promise<{ id: string; fullName: string } | { error: string; candidates?: AmbiguousCandidate[] }> {
  const { candidates } = await resolveOwnPatient(ctx, ref);
  if (candidates.length === 0) {
    return { error: "Nu am găsit pacientul printre pacienții dumneavoastră." };
  }
  if (candidates.length > 1) {
    return {
      error: `Mai mulți pacienți se potrivesc: ${candidates
        .map((c) => c.fullName + (c.lastVisitLocal ? ` (ultima vizită ${c.lastVisitLocal})` : ""))
        .join(", ")}. Cereți medicului să aleagă, apoi propuneți din nou cu patientId.`,
      candidates: candidates.map((c) => ({
        id: c.id,
        fullName: c.fullName,
        lastVisitLocal: c.lastVisitLocal,
        nextAppointmentLocal: c.nextAppointmentLocal,
      })),
    };
  }
  return { id: candidates[0].id, fullName: candidates[0].fullName };
}

async function patientPhone(
  ctx: PracticeContext,
  patientId: string,
): Promise<string | null> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients", patientId },
    async (tx) =>
      (await tx.execute(sql`
        select phone from tier2.patients where id = ${patientId}
      `)) as unknown as { phone: string | null }[],
  );
  return rows[0]?.phone ?? null;
}

export async function proposeBooking(
  ctx: PracticeContext,
  input: { patientName?: string; patientId?: string; visitTypeName?: string; startsAtIso: string },
): Promise<ProposeResult> {
  const startsAt = parseModelInstant(input.startsAtIso);
  if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() < Date.now()) {
    return { ok: false, reason: "Data propusă este invalidă sau în trecut." };
  }
  const patient = await resolveOnePatient(ctx, { patientId: input.patientId, name: input.patientName });
  if ("error" in patient) return { ok: false, reason: patient.error, ...(patient.candidates ? { candidates: patient.candidates } : {}) };
  const phone = await patientPhone(ctx, patient.id);
  if (!phone) {
    return { ok: false, reason: "Pacientul nu are un număr de telefon în fișă." };
  }

  // Visit type: by name when given, else the physician's specialty default.
  const types = await db1
    .select({ id: visitTypes.id, name: visitTypes.name })
    .from(visitTypes)
    .where(and(eq(visitTypes.practiceId, ctx.practiceId), eq(visitTypes.active, true)));
  const wanted = input.visitTypeName?.trim().toLowerCase();
  const vt = wanted
    ? types.find((t) => t.name.toLowerCase().includes(wanted))
    : types[0];
  if (!vt) return { ok: false, reason: "Nu am găsit tipul de vizită." };

  return {
    ok: true,
    proposal: {
      kind: "booking",
      visitTypeId: vt.id,
      visitTypeName: vt.name,
      startsAtIso: startsAt.toISOString(),
      patientId: patient.id,
      patientName: patient.fullName,
      patientPhone: phone,
      summary: `Programare: ${patient.fullName} · ${vt.name} · ${dateRo(startsAt.toISOString())}`,
    },
  };
}

// The patient's upcoming appointment WITH THIS physician — the only universe
// reschedule/cancel may name. Default: the next one. With `onDateIso`, the
// one on that calendar day (Bucharest), so "mută programarea de vineri" can
// target a specific appointment when the patient has several.
async function ownUpcomingAppointment(
  ctx: PracticeContext,
  patientRef: string,
  onDateIso?: string,
): Promise<{ id: string; startsAt: Date } | null | { error: string }> {
  const rows = await db1
    .select({ id: appointments.id, startsAt: appointments.startsAt })
    .from(appointments)
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.physicianId, ctx.memberId),
        eq(appointments.patientRef, patientRef),
        gte(appointments.startsAt, new Date()),
        inArray(appointments.status, ["booked", "confirmed"]),
      ),
    )
    .orderBy(appointments.startsAt)
    .limit(20);
  if (rows.length === 0) return null;
  if (!onDateIso) return rows[0];

  // Romania's day the doctor named, whatever offset the model wrote (#98).
  const wanted = appDayOf(onDateIso);
  if (!wanted) return { error: "Data indicată este invalidă." };
  const match = rows.find((r) => appDayKey(new Date(r.startsAt)) === wanted);
  return (
    match ?? {
      error: `Pacientul nu are o programare pe ${appDayStart(wanted).toLocaleDateString("ro-RO", { timeZone: "Europe/Bucharest" })}. Programări viitoare: ${rows
        .map((r) => dateRo(new Date(r.startsAt).toISOString()))
        .join("; ")}.`,
    }
  );
}

export async function proposeReschedule(
  ctx: PracticeContext,
  input: { patientName?: string; patientId?: string; startsAtIso: string; currentDateIso?: string },
): Promise<ProposeResult> {
  const startsAt = parseModelInstant(input.startsAtIso);
  if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() < Date.now()) {
    return { ok: false, reason: "Data propusă este invalidă sau în trecut." };
  }
  const patient = await resolveOnePatient(ctx, { patientId: input.patientId, name: input.patientName });
  if ("error" in patient) return { ok: false, reason: patient.error, ...(patient.candidates ? { candidates: patient.candidates } : {}) };
  const appt = await ownUpcomingAppointment(ctx, patient.id, input.currentDateIso);
  if (!appt) {
    return { ok: false, reason: "Pacientul nu are o programare viitoare la dumneavoastră." };
  }
  if ("error" in appt) return { ok: false, reason: appt.error };
  return {
    ok: true,
    proposal: {
      kind: "reschedule",
      appointmentId: appt.id,
      startsAtIso: startsAt.toISOString(),
      patientName: patient.fullName,
      summary: `Reprogramare: ${patient.fullName} → ${dateRo(startsAt.toISOString())}`,
    },
  };
}

export async function proposeCancellation(
  ctx: PracticeContext,
  input: { patientName?: string; patientId?: string; currentDateIso?: string },
): Promise<ProposeResult> {
  const patient = await resolveOnePatient(ctx, { patientId: input.patientId, name: input.patientName });
  if ("error" in patient) return { ok: false, reason: patient.error, ...(patient.candidates ? { candidates: patient.candidates } : {}) };
  const appt = await ownUpcomingAppointment(ctx, patient.id, input.currentDateIso);
  if (!appt) {
    return { ok: false, reason: "Pacientul nu are o programare viitoare la dumneavoastră." };
  }
  if ("error" in appt) return { ok: false, reason: appt.error };
  return {
    ok: true,
    proposal: {
      kind: "cancellation",
      appointmentId: appt.id,
      patientName: patient.fullName,
      summary: `Anulare: ${patient.fullName} · ${dateRo(appt.startsAt.toISOString())}`,
    },
  };
}

/**
 * A message to a patient becomes a proposed Notă de la medic (#92, plan Q30):
 * the Medic reads the exact text on the card and sends it to the patient's
 * Fișa in the portal. With the portal off there is nowhere to send it.
 */
export async function proposeFollowupMessage(
  ctx: PracticeContext,
  input: { patientName?: string; patientId?: string; message?: string },
  opts: { enabled?: boolean } = {},
): Promise<ProposeResult> {
  if (!(opts.enabled ?? patientAccountsEnabled())) return { ok: false, reason: NOTES_OFF_RO };
  const body = cleanNote(input.message);
  if (!body) return { ok: false, reason: "Textul notei lipsește sau este prea lung." };
  const patient = await resolveOnePatient(ctx, { patientId: input.patientId, name: input.patientName });
  if ("error" in patient) return { ok: false, reason: patient.error, ...(patient.candidates ? { candidates: patient.candidates } : {}) };
  return {
    ok: true,
    proposal: {
      kind: "physician_note",
      patientId: patient.id,
      patientName: patient.fullName,
      body,
      summary: `Notă de la medic pentru ${patient.fullName}`,
    },
  };
}

export async function executeWriteTool(
  ctx: PracticeContext,
  name: string,
  input: Record<string, unknown>,
): Promise<ProposeResult> {
  switch (name) {
    case "proposeBooking":
      return proposeBooking(ctx, input as Parameters<typeof proposeBooking>[1]);
    case "proposeReschedule":
      return proposeReschedule(ctx, input as Parameters<typeof proposeReschedule>[1]);
    case "proposeCancellation":
      return proposeCancellation(ctx, input as Parameters<typeof proposeCancellation>[1]);
    case "proposeFollowupMessage":
      return proposeFollowupMessage(ctx, input as Parameters<typeof proposeFollowupMessage>[1]);
    default:
      throw new Error(`unknown write tool: ${name}`);
  }
}

export const WRITE_TOOL_NAMES = new Set([
  "proposeBooking",
  "proposeReschedule",
  "proposeCancellation",
  "proposeFollowupMessage",
]);
