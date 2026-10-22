import "server-only";

import { sql } from "drizzle-orm";

import { runWithAuditedSystemContext } from "@/lib/db/session";

// What an appointment change does to its forms (plan Pas 4, gap G9).
// Best-effort: the calendar change already happened and must not fail on this.

/** A cancelled appointment's link stops: no invitation goes out for it any more. */
export async function revokeFormsForCancelled(practiceId: string, appointmentId: string): Promise<void> {
  try {
    await runWithAuditedSystemContext(
      practiceId,
      { action: "invitation.write", resourceTable: "tier2.patient_invitation", resourceId: appointmentId },
      (tx) =>
        tx.execute(sql`
          update tier2.patient_invitation
          set status = 'revoked', updated_at = now()
          where appointment_ref = ${appointmentId} and status in ('sent', 'opened')
        `),
    );
  } catch (err) {
    console.error("[forms] revoking for a cancelled appointment failed:", err instanceof Error ? err.message : err);
  }
}

/** A moved appointment moves its forms' due date with it. */
export async function moveFormsDue(practiceId: string, appointmentId: string, startsAt: Date): Promise<void> {
  try {
    await runWithAuditedSystemContext(
      practiceId,
      { action: "form_assignment.write", resourceTable: "tier2.form_assignment", resourceId: appointmentId },
      (tx) =>
        tx.execute(sql`
          update tier2.form_assignment
          set due_at = ${startsAt.toISOString()}::timestamptz, updated_at = now()
          where appointment_ref = ${appointmentId} and status in ('pending', 'in_progress')
        `),
    );
  } catch (err) {
    console.error("[forms] moving the due date failed:", err instanceof Error ? err.message : err);
  }
}
