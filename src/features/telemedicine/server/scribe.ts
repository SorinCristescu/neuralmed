import "server-only";

import { and, eq } from "drizzle-orm";

import { startCaptureForContext, type StartCaptureResult } from "@/features/scribe/server/capture";
import { ownSession } from "@/features/telemedicine/server/call";
import { isPhysician } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments } from "@/lib/db/tier1/schema";

// The scribe in the call (#255, plan T6, Q-C4): the doctor starts it, only
// once the patient is in the call and only with the consent the patient gave
// in the portal for this Teleconsultație (Q-B3). The visit binds to the
// appointment and is «telemedicine»; its audio is deleted once the draft is
// saved (inngest/process-visit-recording.ts).

export async function startTeleconsultScribe(
  ctx: PracticeContext,
  appointmentId: string,
): Promise<StartCaptureResult & { patientId?: string }> {
  const refuse = (message: string): StartCaptureResult => ({ ok: false, error: { code: "VALIDATION", message } });
  if (!isPhysician(ctx)) return refuse("Scribe-ul îl pornește medicul.");
  const session = await ownSession(ctx, appointmentId);
  if (!session) return refuse("Teleconsultația nu a fost găsită.");
  if (session.endedAt) return refuse("Teleconsultația s-a încheiat.");
  if (!session.admittedAt) return refuse("Scribe-ul pornește după ce primiți pacientul în apel.");
  const [appt] = await db1
    .select({ patientId: appointments.patientRef, visitTypeId: appointments.visitTypeId })
    .from(appointments)
    .where(and(eq(appointments.id, appointmentId), eq(appointments.practiceId, ctx.practiceId)));
  if (!appt) return refuse("Teleconsultația nu a fost găsită.");
  const r = await startCaptureForContext(ctx, {
    patientId: appt.patientId,
    visitTypeId: appt.visitTypeId,
    teleconsultAppointmentId: appointmentId,
  });
  return r.ok ? { ...r, patientId: appt.patientId } : r;
}
