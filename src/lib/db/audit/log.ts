import { sql } from "drizzle-orm";

import { dbAudit } from "@/lib/db/audit/client";

export type AuditAction =
  | `${string}.read`
  | `${string}.write`
  | `${string}.confirm`
  | `${string}.delete`;

export type AccessLogEntry = {
  actorClerkId: string;
  actorMemberId?: string;
  practiceId: string;
  action: AuditAction;
  patientId?: string;
  resourceTable?: string;
  resourceId?: string;
};

// Write-through audit logger (TASK-010): the tier2 data-access layer calls
// this on every PHI read/write. audit_writer is INSERT-only — no RETURNING
// (SELECT is not granted), no updates, ever. Raw SQL keeps this module free
// of a drizzle schema that would invite reads.
export async function logAccess(entry: AccessLogEntry): Promise<void> {
  await dbAudit.execute(sql`
    INSERT INTO audit.access_log
      (actor_clerk_id, actor_member_id, practice_id, action,
       patient_id, resource_table, resource_id)
    VALUES
      (${entry.actorClerkId}, ${entry.actorMemberId ?? null},
       ${entry.practiceId}, ${entry.action}, ${entry.patientId ?? null},
       ${entry.resourceTable ?? null}, ${entry.resourceId ?? null})
  `);
}
