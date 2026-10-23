"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import {
  bookAppointmentForContext,
  cancelAppointmentForContext,
  rescheduleAppointmentForContext,
} from "@/features/schedule/server/appointments";
import { sendPracticeWhatsApp } from "@/features/reception/server/messages";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  cabinetTelephony,
  practices,
} from "@/lib/db/tier1/schema";

// 🔴 The confirmation commit (TASK-103, spec §4). The agent turn only ever
// produced a PROPOSAL; this action runs on the physician's explicit click,
// re-validates everything server-side (the payload transits the client), and
// reuses the schedule/reception commit engines. Own-scoping is re-checked
// here — a tampered proposal cannot touch another physician's appointment.

const proposalSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("booking"),
    visitTypeId: z.uuid(),
    startsAtIso: z.string(),
    patientId: z.uuid().optional(),
    patientName: z.string().min(1).max(255),
    patientPhone: z.string().min(5).max(32),
  }),
  z.object({
    kind: z.literal("reschedule"),
    appointmentId: z.uuid(),
    startsAtIso: z.string(),
  }),
  z.object({
    kind: z.literal("cancellation"),
    appointmentId: z.uuid(),
  }),
  z.object({
    kind: z.literal("followup_message"),
    patientPhone: z.string().min(5).max(32),
    body: z.string().min(1).max(1000),
  }),
]);

export type CommitResult = { ok: true } | { ok: false; error: string };

// Reschedule/cancel may only touch the physician's OWN appointment.
async function assertOwnAppointment(
  ctx: PracticeContext,
  appointmentId: string,
): Promise<boolean> {
  const [row] = await db1
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        eq(appointments.id, appointmentId),
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.physicianId, ctx.memberId),
      ),
    )
    .limit(1);
  return Boolean(row);
}

export async function commitProposal(input: {
  proposal: z.infer<typeof proposalSchema>;
}): Promise<CommitResult> {
  const parsed = proposalSchema.safeParse(input.proposal);
  if (!parsed.success) return { ok: false, error: "Propunere invalidă." };
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) {
    return { ok: false, error: "Doar medicul poate confirma acțiuni." };
  }
  const p = parsed.data;

  switch (p.kind) {
    case "booking": {
      const result = await bookAppointmentForContext(ctx, {
        visitTypeId: p.visitTypeId,
        physicianId: ctx.memberId, // always the caller — never from the payload
        startsAt: p.startsAtIso,
        // The patient the assistant already found; an older proposal without
        // the id goes through Potrivirea pacientului.
        patient: p.patientId
          ? { patientId: p.patientId }
          : { name: p.patientName, phone: p.patientPhone, whenUnsure: "create" },
        channel: "staff",
      });
      return "ok" in result && result.ok
        ? { ok: true }
        : { ok: false, error: result.error.message };
    }
    case "reschedule": {
      if (!(await assertOwnAppointment(ctx, p.appointmentId))) {
        return { ok: false, error: "Programarea nu vă aparține." };
      }
      const result = await rescheduleAppointmentForContext(ctx, {
        appointmentId: p.appointmentId,
        startsAt: p.startsAtIso,
      });
      return "ok" in result && result.ok
        ? { ok: true }
        : { ok: false, error: result.error.message };
    }
    case "cancellation": {
      if (!(await assertOwnAppointment(ctx, p.appointmentId))) {
        return { ok: false, error: "Programarea nu vă aparține." };
      }
      const result = await cancelAppointmentForContext(ctx, {
        appointmentId: p.appointmentId,
      });
      return "ok" in result && result.ok
        ? { ok: true }
        : { ok: false, error: result.error.message };
    }
    case "followup_message": {
      const [practice] = await db1
        .select({ receptionPhone: cabinetTelephony.twilioNumber })
        .from(cabinetTelephony)
        .where(eq(cabinetTelephony.practiceId, ctx.practiceId))
        .limit(1);
      if (!practice?.receptionPhone) {
        return { ok: false, error: "Cabinetul nu are un număr WhatsApp configurat." };
      }
      // Self-identification rule (assistant spec §5): assistant-drafted
      // content that reaches a patient reads as automated.
      const body = `${p.body}\n\n(mesaj redactat automat, trimis la cererea medicului)`;
      try {
        const sent = await sendPracticeWhatsApp({
          practiceId: ctx.practiceId,
          fromNumber: practice.receptionPhone,
          patientPhone: p.patientPhone,
          body,
        });
        return sent
          ? { ok: true }
          : { ok: false, error: "Mesajul nu a putut fi trimis (canal neconfigurat)." };
      } catch {
        return { ok: false, error: "Mesajul nu a putut fi trimis." };
      }
    }
  }
}
