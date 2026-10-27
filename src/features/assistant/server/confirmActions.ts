"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import {
  bookAppointmentForContext,
  cancelAppointmentForContext,
  rescheduleAppointmentForContext,
} from "@/features/schedule/server/appointments";
import { resolveOwnPatient } from "@/features/assistant/server/tools.read";
import { sendPhysicianNoteForContext } from "@/features/physician-notes/server/notes";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments } from "@/lib/db/tier1/schema";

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
    kind: z.literal("physician_note"),
    patientId: z.uuid(),
    body: z.string().min(1).max(4000),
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
    case "physician_note": {
      // Only the Medic's own Pacient, re-checked: the payload transited the client.
      const { candidates } = await resolveOwnPatient(ctx, { patientId: p.patientId });
      if (!candidates.some((c) => c.id === p.patientId)) {
        return { ok: false, error: "Pacientul nu este al dumneavoastră." };
      }
      const result = await sendPhysicianNoteForContext(ctx, { patientId: p.patientId, body: p.body, source: "assistant" });
      if (result.ok) return { ok: true };
      return {
        ok: false,
        error: result.error === "off" ? "Portalul pacientului nu este încă pornit." : "Nota nu a putut fi trimisă.",
      };
    }
  }
}
